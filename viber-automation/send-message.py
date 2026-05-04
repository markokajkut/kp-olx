#!/usr/bin/env python3
"""Send a Viber message via Appium / UiAutomator2.

Flow (matches the screenshots in the project):
  1. Home → force-stop Viber → launch from launcher → wait for chats list.
  2. Tap the purple "compose / new chat" FAB at the bottom-right.
  3. On the "New chat" screen, tap the magnifier (search) in the top-right.
  4. Type the recipient phone number, then tap the "Add +<intl>..." row.
  5. In the chat, type the message and tap the send button.
  6. (Single) go Home, then terminate session. (Batch) after each send, press
     Home; the next number repeats: Home → force-stop Viber → launch Viber →
     wait for main screen → same tap flow.

Usage:
  python send-message.py <phone> <message>
  python send-message.py 066138838 "Caoo"
  python send-message.py +38766138838 "Hi"
  python send-message.py --csv my-test.csv -m "TEST" --dry-run
  python send-message.py --csv path/to-olx-listings.csv -m "Hello" \\
      --category "IPTV" --location "Sarajevo"
  # Test CSV: several numbers in one cell as comma-separated (quote the field in CSV)
  python send-message.py --csv test.csv -m "Hi" --phone-split comma
"""
from __future__ import annotations

import argparse
import csv
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

from appium import webdriver
from appium.options.android import UiAutomator2Options
from appium.webdriver.common.appiumby import AppiumBy
from selenium.common.exceptions import (
    NoSuchElementException,
    StaleElementReferenceException,
    WebDriverException,
)

VIBER_PACKAGE = "com.viber.voip"
APPIUM_SERVER = "http://127.0.0.1:4723"

Locator = Tuple[str, str]


# --------------------------------------------------------------------------- #
# adb helpers                                                                  #
# --------------------------------------------------------------------------- #


def _adb_path() -> str:
    return shutil.which("adb") or os.path.join(
        os.environ.get("ANDROID_HOME", ""),
        "platform-tools",
        "adb",
    )


def _adb_base(driver) -> List[str]:
    udid = driver.capabilities.get("deviceUDID") or driver.capabilities.get(
        "appium:deviceUDID"
    )
    cmd = [_adb_path()]
    if udid:
        cmd.extend(["-s", udid])
    return cmd


def adb_tap(driver, x: int, y: int) -> None:
    cmd = _adb_base(driver) + ["shell", "input", "tap", str(x), str(y)]
    subprocess.run(cmd, check=True)


def adb_text(driver, text: str) -> None:
    # `adb shell input text` — spaces must be %s-escaped. `+` and digits are
    # sent as UTF-8; the Appium `send_keys` path is used first and handles + well.
    safe = text.replace(" ", "%s")
    cmd = _adb_base(driver) + ["shell", "input", "text", safe]
    subprocess.run(cmd, check=True)


def adb_keyevent_back(driver) -> None:
    subprocess.run(
        _adb_base(driver) + ["shell", "input", "keyevent", "4"],
        check=True,
    )


def adb_keyevent_home(driver) -> None:
    # KEYCODE_HOME = 3 — leave the current app; next iteration can cold-open Viber.
    subprocess.run(
        _adb_base(driver) + ["shell", "input", "keyevent", "3"],
        check=True,
    )


def adb_am_force_stop_viber(driver) -> None:
    subprocess.run(
        _adb_base(driver) + ["shell", "am", "force-stop", VIBER_PACKAGE],
        check=False,
    )


def adb_am_launch_viber_from_launcher(driver) -> None:
    """Start Viber the same way tapping the icon does (no prior activate_app)."""
    base = _adb_base(driver)
    # monkey opens the default launcher activity for the package
    r = subprocess.run(
        base
        + [
            "shell",
            "monkey",
            "-p",
            VIBER_PACKAGE,
            "-c",
            "android.intent.category.LAUNCHER",
            "1",
        ],
        capture_output=True,
    )
    if r.returncode != 0:
        subprocess.run(
            base
            + [
                "shell",
                "am",
                "start",
                "-a",
                "android.intent.action.MAIN",
                "-c",
                "android.intent.category.LAUNCHER",
                "-p",
                VIBER_PACKAGE,
            ],
            check=False,
        )


# --------------------------------------------------------------------------- #
# click + send_keys with INJECT_EVENTS fallback                                #
# (UiAutomator2 -> UiAutomation.injectInputEvent fails on MIUI/HyperOS)        #
# --------------------------------------------------------------------------- #


def _is_inject_events_error(e: Exception) -> bool:
    s = str(e)
    return "INJECT_EVENTS" in s or ("SecurityException" in s and "Inject" in s)


def safe_click(driver, el) -> None:
    try:
        el.click()
        return
    except WebDriverException as e:
        if not _is_inject_events_error(e):
            raise
    r = el.rect
    cx = r["x"] + r["width"] // 2
    cy = r["y"] + r["height"] // 2
    print(f"  [fallback] adb tap {cx},{cy}")
    adb_tap(driver, cx, cy)


def safe_send_keys(driver, el, text: str) -> None:
    try:
        el.send_keys(text)
        return
    except WebDriverException as e:
        if not _is_inject_events_error(e):
            raise
    print("  [fallback] adb shell input text")
    safe_click(driver, el)
    time.sleep(0.25)
    adb_text(driver, text)


# --------------------------------------------------------------------------- #
# locator helpers                                                              #
# --------------------------------------------------------------------------- #


_NODE_RE = re.compile(r"<([a-zA-Z][\w.$]*)\s+([^>]+?)/?>")
_ATTR_RE = re.compile(r'([\w\-]+)="([^"]*)"')


def dump_meaningful_nodes(driver, limit: int = 60) -> str:
    """Return a compact, human-readable list of UI nodes that actually carry
    text / content-desc / a non-id-less resource-id. Useful for debugging
    failures where the raw page_source is dominated by outer FrameLayouts.
    """
    try:
        src = driver.page_source
    except WebDriverException:
        return "<page_source unavailable>"

    out: List[str] = []
    for m in _NODE_RE.finditer(src):
        cls = m.group(1)
        attrs = dict(_ATTR_RE.findall(m.group(2)))
        text = attrs.get("text", "").strip()
        desc = attrs.get("content-desc", "").strip()
        rid = attrs.get("resource-id", "")
        clickable = attrs.get("clickable", "")
        bounds = attrs.get("bounds", "")
        if not (text or desc or (rid and rid != "")):
            continue
        out.append(
            f"  cls={cls.split('.')[-1]:<22}"
            f" rid={rid or '-'}"
            f" text={text[:60]!r}"
            f" desc={desc[:40]!r}"
            f" click={clickable}"
            f" {bounds}"
        )
        if len(out) >= limit:
            break
    return "\n".join(out) or "(no nodes with text/content-desc/resource-id)"


def find_first(driver, locators: Iterable[Locator], timeout: float = 15):
    end = time.time() + timeout
    last_err: Exception | None = None
    while time.time() < end:
        for by, value in locators:
            try:
                return driver.find_element(by, value)
            except (NoSuchElementException, StaleElementReferenceException) as e:
                last_err = e
        time.sleep(0.4)
    raise NoSuchElementException(
        f"None of the locators matched within {timeout}s: {list(locators)}"
    ) from last_err


def wait_viber_chats_list_ready(driver, timeout: float = 25.0) -> None:
    """Wait until the main Viber UI (chats + compose FAB) is up after cold start."""
    locators: List[Locator] = [
        (AppiumBy.ID, f"{VIBER_PACKAGE}:id/start_chat_btn"),
        (AppiumBy.ACCESSIBILITY_ID, "Chats"),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().text("Chats")'),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().descriptionContains("Chats")'),
    ]
    try:
        find_first(driver, locators, timeout=timeout)
    except NoSuchElementException:
        print("  [warn] could not confirm Viber chats list; waiting 3s and continuing")
        time.sleep(3.0)
    else:
        time.sleep(1.2)


def go_home_after_batch_iteration(driver) -> None:
    print(">> Home (next iteration will cold-open Viber again)")
    adb_keyevent_home(driver)
    time.sleep(0.5)


# --------------------------------------------------------------------------- #
# CSV / outreach: phones + filters                                            #
# --------------------------------------------------------------------------- #


def prepare_viber_for_outreach(driver) -> None:
    """Before each send: Home, kill Viber, start it from the launcher, wait for UI.
    Avoids the old pattern (activate + many Back) which could leave a bad
    screen while Viber was still running.
    """
    print(">> session reset: Home → force-stop Viber → launcher start → wait for UI")
    adb_keyevent_home(driver)
    time.sleep(0.5)
    adb_am_force_stop_viber(driver)
    time.sleep(0.4)
    adb_am_launch_viber_from_launcher(driver)
    time.sleep(2.0)
    try:
        driver.activate_app(VIBER_PACKAGE)
    except WebDriverException as e:
        print(f"  [warn] activate_app after relaunch: {e!s}")
    time.sleep(1.0)
    wait_viber_chats_list_ready(driver)


def normalize_phone_for_viber(raw: str) -> str:
    """String to type into Viber’s number search. Strips edges only: keeps
    international +387…, does **not** rewrite to 0-prefixed local form.
    """
    return (raw or "").strip()


def split_phones_cell(value: str, mode: str = "auto") -> List[str]:
    """Parse multiple numbers from a single CSV *phones* cell.

    * **auto** — split on newlines, ``;`` ``,`` ``|`` (any mix). Good for
      analytics output (``;``) or ad-hoc test files.
    * **comma** — split on commas only (and line breaks, then by comma).
      Use when you edit the cell as ``061...,+387...,`` so each number is
      between commas. If the value is *not* quoted, bare commas can break
      the CSV into extra columns; quote the field in the CSV.
    """
    if not (value and str(value).strip()):
        return []
    s = str(value).strip()
    if mode == "comma":
        out: List[str] = []
        for line in s.splitlines():
            for p in re.split(r",\s*", line):
                t = p.strip()
                if t:
                    out.append(t)
        return out
    return [p.strip() for p in re.split(r"[\n;,|]+", s) if p.strip()]


def _location_filter_match(row: Dict[str, str], loc_filter: str) -> bool:
    a = (row.get("location") or "").casefold()
    b = (loc_filter or "").strip().casefold()
    return b in a


def _category_filter_match(row: Dict[str, str], cat_filter: str) -> bool:
    a = (row.get("category") or "").casefold()
    b = (cat_filter or "").strip().casefold()
    return b in a


def read_listing_rows_from_csv(path: Path) -> Tuple[str, List[Dict[str, str]]]:
    with path.open(newline="", encoding="utf-8", errors="replace") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames:
            raise SystemExit("CSV is empty or has no header row")
        fn = reader.fieldnames
        fn_lower = {n.strip().lower(): n for n in fn if n}
        # `category` and `location` are optional (e.g. minimal test CSVs with
        # only a phones column). Filters and labels use .get with defaults.
        phone_h: Optional[str] = None
        for k in ("phones", "phone", "phone(s)"):
            if k in fn_lower:
                phone_h = fn_lower[k]
                break
        if not phone_h:
            raise SystemExit(
                "CSV must have a 'phones' column (or 'phone' / 'phone(s)')"
            )
        rows = [
            {k: (v if v is not None else "") for k, v in row.items()}
            for row in reader
        ]
    return phone_h, rows


def try_dismiss_not_on_viber_dialog(driver) -> bool:
    """If a 'not a Viber user' dialog is on screen, dismiss; return True if seen."""
    markers: List[Locator] = [
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textContains("not on Viber")',
        ),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().textContains("Not on Viber")'),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().textContains("nije korisnik")'),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().textContains("not a Viber")'),
    ]
    found = False
    for by, val in markers:
        try:
            if driver.find_elements(by, val):
                found = True
                break
        except WebDriverException:
            continue
    if not found:
        return False
    ok_locs: List[Locator] = [
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().text("OK")'),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().text("Ok")'),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().text("Got it")'),
        (AppiumBy.ANDROID_UIAUTOMATOR, 'new UiSelector().text("GOT IT")'),
    ]
    for by, val in ok_locs:
        try:
            b = find_first(driver, [(by, val)], timeout=2)
            safe_click(driver, b)
            time.sleep(0.4)
        except (NoSuchElementException, WebDriverException):
            continue
    return True


def run_send_message_flow(driver, phone: str, message: str) -> bool:
    """Run compose → search → add → send. Return False on any recoverable error."""
    try:
        print(">> step 1/4: tap compose FAB")
        open_compose_fab(driver)
        time.sleep(2)
        print(">> step 2/4: tap search icon")
        open_search(driver)
        time.sleep(1.5)
        print(f">> step 3/4: type phone {phone!r} and tap 'Add +...'")
        type_phone_and_add(driver, phone)
        time.sleep(2.0)
        if try_dismiss_not_on_viber_dialog(driver):
            print(
                f"  [warn] {phone!r} — Viber reports this number is not a Viber user "
                "(or similar). Skipping."
            )
            return False

        print(">> step 4/4: write message and tap send")
        write_and_send(driver, message)
        time.sleep(1.2)
        print(">> message sent")
        return True
    except (NoSuchElementException, WebDriverException) as e:
        print(
            f"  [warn] {phone!r} — could not complete send: {e.__class__.__name__}: {e!s}"
        )
        return False
    except Exception as e:  # noqa: BLE001
        print(
            f"  [warn] {phone!r} — unexpected error: {e.__class__.__name__}: {e!s}"
        )
        return False


# --------------------------------------------------------------------------- #
# flow steps                                                                   #
# --------------------------------------------------------------------------- #


def _on_new_chat_screen(driver) -> bool:
    """Return True if the 'New chat' screen is currently visible."""
    probes: List[Locator] = [
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().text("New chat")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textContains("New Group or Community")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textContains("New Channel")',
        ),
    ]
    for by, value in probes:
        try:
            driver.find_element(by, value)
            return True
        except (NoSuchElementException, StaleElementReferenceException):
            continue
    return False


def open_compose_fab(driver) -> None:
    """Tap the purple "new chat" FAB at the bottom-right of the chats list.

    Strategy:
      1. Try a list of resource-ids / content-descs that hit the FAB directly.
      2. Otherwise, tap candidate coordinates (the FAB sits above the bottom
         tab bar — its exact ratio varies across Viber versions, so we try
         several) and verify by waiting for the "New chat" screen to appear.
    """
    locators: List[Locator] = [
        (AppiumBy.ACCESSIBILITY_ID, "New chat"),
        (AppiumBy.ACCESSIBILITY_ID, "Compose"),
        (AppiumBy.ACCESSIBILITY_ID, "Start a chat"),
        (AppiumBy.ID, f"{VIBER_PACKAGE}:id/start_chat_btn"),
        (AppiumBy.ID, f"{VIBER_PACKAGE}:id/start_new_chat_button"),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionContains("New chat")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionContains("compose")',
        ),
        (
            AppiumBy.XPATH,
            '//android.widget.ImageButton[contains(@content-desc,"chat")]',
        ),
    ]
    try:
        el = find_first(driver, locators, timeout=6)
        safe_click(driver, el)
        if _wait_for(_on_new_chat_screen, driver, timeout=4):
            return
    except NoSuchElementException:
        pass

    # Coordinate fallback. The bottom tab bar (~88%h) and the gesture nav
    # (~96%h) sit BELOW the FAB. Aim for ~82%h, which clears both. We try a
    # few candidates and keep the first one that lands us on "New chat".
    size = driver.get_window_size()
    w, h = size["width"], size["height"]
    candidates: List[Tuple[int, int]] = [
        (int(w * 0.89), int(h * 0.82)),  # most common
        (int(w * 0.90), int(h * 0.78)),  # FAB sitting higher up
        (int(w * 0.86), int(h * 0.84)),  # FAB nearer the tab bar
    ]
    for x, y in candidates:
        print(f"  [fallback] tapping FAB by coords {x},{y}")
        adb_tap(driver, x, y)
        if _wait_for(_on_new_chat_screen, driver, timeout=3):
            return

    raise NoSuchElementException(
        "Could not open 'New chat' screen — FAB locators and coordinate "
        "fallbacks all failed. Inspect the chats screen via Appium Inspector "
        "and add the correct resource-id / content-desc to open_compose_fab()."
    )


def _wait_for(predicate, driver, timeout: float = 5.0) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        try:
            if predicate(driver):
                return True
        except WebDriverException:
            pass
        time.sleep(0.4)
    return False


def open_search(driver) -> None:
    """Tap the magnifier in the top-right of the New-chat screen."""
    locators: List[Locator] = [
        (AppiumBy.ID, f"{VIBER_PACKAGE}:id/menu_search"),
        (AppiumBy.ACCESSIBILITY_ID, "Search"),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionContains("Search")',
        ),
        (
            AppiumBy.XPATH,
            '//android.widget.ImageView[contains(@content-desc,"earch")]',
        ),
    ]
    el = find_first(driver, locators, timeout=10)
    safe_click(driver, el)


def type_phone_and_add(driver, phone: str) -> None:
    """Type the phone number, then tap the "Add +<intl>..." suggestion row.

    The search field on Viber's "Enter name or number" screen isn't always a
    plain ``android.widget.EditText`` — depending on the build it can be
    ``SearchView.SearchAutoComplete`` or a custom subclass. We therefore look
    for it by hint text, by ``focused`` flag, by common Viber resource-ids,
    and finally by ``*EditText`` class-name suffix.
    """
    edit_locators: List[Locator] = [
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().focused(true).className("android.widget.EditText")',
        ),
        (
            AppiumBy.ID,
            f"{VIBER_PACKAGE}:id/search_src_text",
        ),
        (AppiumBy.ID, "android:id/search_src_text"),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textContains("Enter name or number")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().resourceIdMatches(".*search.*")'
            '.className("android.widget.EditText")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().classNameMatches(".*EditText|.*AutoComplete")',
        ),
        (AppiumBy.CLASS_NAME, "android.widget.EditText"),
        (AppiumBy.XPATH, '//*[contains(@class,"EditText")]'),
        (AppiumBy.XPATH, '//*[contains(@class,"AutoComplete")]'),
    ]
    try:
        edit = find_first(driver, edit_locators, timeout=10)
    except NoSuchElementException:
        # Last-ditch: dump the page source so the user can inspect the screen
        # they're actually on, and raise with that hint.
        try:
            src = driver.page_source[:1500]
        except WebDriverException:
            src = "<page_source unavailable>"
        raise NoSuchElementException(
            "Could not locate the search input on the 'New chat' search "
            "screen. Top of the page source:\n" + src
        )

    edit_rect = None
    try:
        edit_rect = edit.rect
    except WebDriverException:
        pass

    # Don't tap — the field is already focused after the magnifier tap, and
    # clicking again can dismiss the keyboard on some Viber builds.
    safe_send_keys(driver, edit, phone)
    time.sleep(1.5)

    # IMPORTANT: locators must NOT match the EditText we just typed into
    # (it now contains the user's typed phone, e.g. "066138838"). Use
    # prefix-based matchers only — the suggestion row starts with "Add ",
    # "Dodaj " (Bosnian/Croatian/Serbian), or "+", none of which match a
    # typed local number that starts with "0".
    add_locators: List[Locator] = [
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textStartsWith("Add +")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textStartsWith("Dodaj +")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textStartsWith("Add ")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textStartsWith("Dodaj ")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textStartsWith("+387")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().textStartsWith("+")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionStartsWith("Add ")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionStartsWith("Dodaj ")',
        ),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionContains("+387")',
        ),
        (AppiumBy.XPATH, '//*[starts-with(@text,"Add ")]'),
        (AppiumBy.XPATH, '//*[starts-with(@text,"Dodaj ")]'),
        (AppiumBy.XPATH, '//*[starts-with(@text,"+")]'),
        (AppiumBy.XPATH, '//*[contains(@content-desc,"+387")]'),
    ]

    add_btn = None
    try:
        add_btn = find_first(driver, add_locators, timeout=15)
    except NoSuchElementException:
        print("  [debug] suggestion row not found — meaningful UI nodes:")
        print(dump_meaningful_nodes(driver, limit=80))

    if add_btn is not None:
        # Skip if we accidentally matched the EditText itself.
        try:
            cls_name = add_btn.get_attribute("className") or ""
        except WebDriverException:
            cls_name = ""
        if "EditText" in cls_name or "AutoComplete" in cls_name:
            print(f"  [debug] locator matched the EditText ({cls_name}); ignoring")
            add_btn = None

    if add_btn is not None:
        try:
            clickable = add_btn.get_attribute("clickable")
        except WebDriverException:
            clickable = None
        if clickable != "true":
            try:
                add_btn = add_btn.find_element(
                    AppiumBy.XPATH,
                    './ancestor-or-self::*[@clickable="true"][1]',
                )
            except (NoSuchElementException, WebDriverException):
                pass
        try:
            label = add_btn.get_attribute("text") or add_btn.get_attribute("content-desc") or "?"
        except WebDriverException:
            label = "?"
        print(f"  tapping suggestion: {label}")
        safe_click(driver, add_btn)
    else:
        # ------------------------------------------------------------------ #
        # Coordinate fallback: tap just below the search EditText — the      #
        # first suggestion row always sits right under it.                   #
        # ------------------------------------------------------------------ #
        if edit_rect is None:
            raise NoSuchElementException(
                "Typed phone but no suggestion row was found and the "
                "EditText rect was unavailable for a coordinate fallback."
            )
        size = driver.get_window_size()
        cx = edit_rect["x"] + edit_rect["width"] // 2
        cy = edit_rect["y"] + edit_rect["height"] + 80
        cy = min(cy, size["height"] - 50)
        print(f"  [fallback] tapping first suggestion under EditText at {cx},{cy}")
        adb_tap(driver, cx, cy)

    # Verify we actually navigated off the search screen — i.e. the search
    # EditText with the typed phone is gone. If not, the suggestion tap
    # missed; retry with a coord tap below the input.
    if not _wait_for_left_search_screen(driver, phone, timeout=4):
        print("  [debug] still on search screen after tap — retrying coord fallback")
        if edit_rect is not None:
            size = driver.get_window_size()
            cx = edit_rect["x"] + edit_rect["width"] // 2
            cy = edit_rect["y"] + edit_rect["height"] + 80
            cy = min(cy, size["height"] - 50)
            print(f"  [fallback] tap {cx},{cy}")
            adb_tap(driver, cx, cy)
            if _wait_for_left_search_screen(driver, phone, timeout=4):
                return
        # Still stuck — show what's on screen and fail loudly.
        print("  [debug] meaningful UI nodes after failed taps:")
        print(dump_meaningful_nodes(driver, limit=80))
        raise NoSuchElementException(
            "Failed to navigate to the chat screen after tapping the "
            "'Add +...' suggestion. Inspect the dump above and add the "
            "correct locator to type_phone_and_add()."
        )


def _wait_for_left_search_screen(driver, phone: str, timeout: float = 4.0) -> bool:
    """Return True once the search EditText that holds the typed phone is gone."""
    end = time.time() + timeout
    selector = (
        AppiumBy.ANDROID_UIAUTOMATOR,
        f'new UiSelector().textContains("{phone}")',
    )
    while time.time() < end:
        try:
            driver.find_element(*selector)
        except (NoSuchElementException, StaleElementReferenceException):
            return True
        except WebDriverException:
            return True
        time.sleep(0.4)
    return False


def write_and_send(driver, message: str) -> None:
    """In the chat, type the message and tap send."""
    edit = find_first(
        driver,
        [
            (AppiumBy.ID, f"{VIBER_PACKAGE}:id/send_text"),
            (AppiumBy.ID, f"{VIBER_PACKAGE}:id/message_edit_text"),
            (AppiumBy.CLASS_NAME, "android.widget.EditText"),
        ],
        timeout=15,
    )
    safe_click(driver, edit)
    time.sleep(0.2)
    safe_send_keys(driver, edit, message)
    time.sleep(0.4)

    send_locators: List[Locator] = [
        (AppiumBy.ID, f"{VIBER_PACKAGE}:id/btn_send"),
        (AppiumBy.ID, f"{VIBER_PACKAGE}:id/send_button"),
        (AppiumBy.ACCESSIBILITY_ID, "Send"),
        (
            AppiumBy.ANDROID_UIAUTOMATOR,
            'new UiSelector().descriptionContains("Send")',
        ),
    ]
    send = find_first(driver, send_locators, timeout=10)
    safe_click(driver, send)


# --------------------------------------------------------------------------- #
# Appium options                                                               #
# --------------------------------------------------------------------------- #


def build_options() -> UiAutomator2Options:
    options = UiAutomator2Options()
    options.platform_name = "Android"
    options.automation_name = "UiAutomator2"
    options.device_name = "Android"
    options.app_package = VIBER_PACKAGE

    # Workarounds for MIUI / HyperOS ROMs (see test-viber.py for context):
    options.ignore_hidden_api_policy_error = True   # WRITE_SECURE_SETTINGS denied
    options.auto_grant_permissions = False          # avoid `adb install -g`
    options.skip_device_initialization = True       # avoid io.appium.settings -g install
    options.skip_unlock = True                      # avoid `input keyevent` for unlock

    options.no_reset = True
    return options


# --------------------------------------------------------------------------- #
# entry point                                                                  #
# --------------------------------------------------------------------------- #


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Send a Viber message via Appium. Single recipient or "
        "outreach from analytics CSV (see src/scripts/olx-services-analytics.py)."
    )
    parser.add_argument(
        "phone",
        nargs="?",
        help="Recipient phone (single mode), e.g. +38766138838 or 066138838",
    )
    parser.add_argument(
        "message_body",
        nargs="?",
        metavar="MESSAGE",
        help="Message in single mode (or use -m / --message / --msg)",
    )
    parser.add_argument(
        "--csv",
        type=Path,
        metavar="FILE",
        help="OLX *-listings.csv from olx-services-analytics (batch mode)",
    )
    parser.add_argument(
        "-m",
        "--message",
        "--msg",
        dest="message_text",
        help="Message text (required with --csv; optional alt. to positional in single mode)",
    )
    parser.add_argument(
        "--category",
        help="Filter: substring match on category (case-insensitive), optional",
    )
    parser.add_argument(
        "--location",
        help="Filter: substring match on location (case-insensitive), optional",
    )
    parser.add_argument(
        "--phone-split",
        choices=("auto", "comma"),
        default="auto",
        help="How to split several numbers in the `phones` column: 'auto' uses "
        "newlines, semicolons, commas, and pipes. 'comma' only splits on commas "
        "(and across lines) — for simple comma-separated test CSVs. Quote the "
        "cell in the CSV if it contains commas.",
    )
    parser.add_argument(
        "--no-dedupe",
        action="store_true",
        help="Allow messaging the same normalised number more than once",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        metavar="N",
        help="Max successful sends in batch mode (0 = no limit)",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=2.5,
        help="Seconds to wait between batch sends (default: 2.5)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="List targets only; do not start Appium or send",
    )
    parser.add_argument(
        "--server",
        default=APPIUM_SERVER,
        help=f"Appium server URL (default: {APPIUM_SERVER})",
    )
    args = parser.parse_args()

    if args.csv:
        if not args.message_text:
            parser.error(
                "With --csv, set the message: -m 'TEXT'  or  --message 'TEXT'  or  --msg 'TEXT'"
            )
    else:
        msg: Optional[str] = args.message_body
        if msg in (None, "") and args.message_text:
            msg = args.message_text
        if not args.phone or msg in (None, ""):
            parser.error(
                "Single mode:  send-message.py PHONE MESSAGE  or  PHONE -m 'TEXT'\n"
                "  Batch:  --csv path/to-listings.csv  -m 'TEXT'  [--dry-run]  [--category] …"
            )

    # --- single recipient ---
    if not args.csv:
        if args.dry_run:
            print(
                f"[dry-run] would send to {args.phone!r}:\n{msg!r}\n"
                f"(ignoring in dry-run: server={args.server!r})"
            )
            return 0
        assert msg is not None
        print(">> Appium session; cold-open Viber (Home → stop → launch → wait for UI)")
        driver = webdriver.Remote(args.server, options=build_options())
        try:
            prepare_viber_for_outreach(driver)
            if not run_send_message_flow(driver, args.phone, msg):
                return 1
        finally:
            try:
                adb_keyevent_home(driver)
            except Exception:  # noqa: BLE001
                pass
            _terminate_viber_session(driver)
        return 0

    # --- batch from CSV ---
    if not args.csv.is_file():
        print(f"CSV not found: {args.csv}", file=sys.stderr)
        return 1
    _phone_h, raw_rows = read_listing_rows_from_csv(args.csv)
    rows: List[Dict[str, str]] = []
    for row in raw_rows:
        if args.category and not _category_filter_match(row, args.category):
            continue
        if args.location and not _location_filter_match(row, args.location):
            continue
        rows.append(row)
    if not rows:
        print("No rows after --category / --location filters", file=sys.stderr)
        return 1

    jobs: List[Tuple[str, str]] = []  # (dial, label)
    seen_digits: set[str] = set()
    for row in rows:
        cell = (row.get(_phone_h) or "").strip() if _phone_h else ""
        for raw in split_phones_cell(cell, args.phone_split):
            dial = normalize_phone_for_viber(raw)
            if not dial:
                print(f"  [warn] empty phone from row title={row.get('title', '')[:40]!r}")
                continue
            dig = re.sub(r"\D", "", dial)
            if not args.no_dedupe and dig in seen_digits:
                print(f"  [skip] duplicate {dial!r} (use --no-dedupe to force)")
                continue
            if not args.no_dedupe:
                seen_digits.add(dig)
            label = f"{row.get('title', '')[:50]} | {row.get('location', '')}"
            jobs.append((dial, label))

    if not jobs:
        print("No phone numbers in filtered rows (phones column empty).", file=sys.stderr)
        return 1

    if args.dry_run:
        mpreview = (args.message_text or "")[:80]
        print(
            f"[dry-run] phone-split={args.phone_split!r}; {len(jobs)} send(s) "
            f"would run; message={mpreview!r}..."
        )
        for dial, label in jobs[:200]:
            print(f"  {dial!r}  {label!r}")
        if len(jobs) > 200:
            print(f"  ... and {len(jobs) - 200} more")
        return 0

    print(
        f">> Appium + batch: {len(jobs)} number(s), phone-split={args.phone_split!r}"
    )
    driver = webdriver.Remote(args.server, options=build_options())
    done = 0
    try:
        for i, (dial, label) in enumerate(jobs):
            if args.limit and done >= args.limit:
                print(">> --limit reached; stopping.")
                break
            print(f"\n>> [{i + 1}/{len(jobs)}] {label}")
            prepare_viber_for_outreach(driver)
            assert args.message_text is not None
            ok = run_send_message_flow(driver, dial, args.message_text)
            if ok:
                done += 1
            go_home_after_batch_iteration(driver)
            if i < len(jobs) - 1 and args.delay > 0:
                time.sleep(args.delay)
    finally:
        try:
            adb_keyevent_home(driver)
        except Exception:  # noqa: BLE001
            pass
        _terminate_viber_session(driver)
    print(f"\n>> batch finished. Successful sends: {done}/{len(jobs)}")
    return 0


def _terminate_viber_session(driver) -> None:
    try:
        print(f">> terminating {VIBER_PACKAGE}")
        driver.terminate_app(VIBER_PACKAGE)
    except Exception as e:  # noqa: BLE001
        print(f"[warn] terminate_app failed: {e}")
    try:
        driver.quit()
    except Exception as e:  # noqa: BLE001
        print(f"[warn] driver.quit() failed: {e}")


if __name__ == "__main__":
    sys.exit(main())
