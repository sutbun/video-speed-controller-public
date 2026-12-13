# Privacy

Last updated: 2026-12-13

## Data collection

Video Speed Controller does not collect personal information,
browsing history, or video viewing history for transmission to the developer.

The extension does not include analytics or telemetry services.

## Data storage

The extension stores user preferences, including playback speed settings,
using the browser's `chrome.storage.sync` API.

The browser may synchronize these settings across the user's signed-in
browsers or devices according to the browser provider's synchronization
settings and privacy policy.

On Netflix, the extension also uses the page's `sessionStorage` to temporarily
retain playback speed between episodes within the browsing session.

## Local processing

The extension reads the active tab's URL in its settings interface to
determine which supported site's settings to display.

This URL is used locally for site selection and is not sent to the developer.

## Backups

Users can export their settings to a JSON file and import settings from a
JSON file. Exported backup files are saved through the browser's download
mechanism at the user's request.

## Network communication

The extension does not send user settings or browsing data to a server
operated by the developer.

The extension operates on supported video sites to control playback speed
and related playback settings. Normal network communication performed by
those sites and the browser is outside the extension's control.

## Changes

This document may be updated when the extension's functionality or data
handling changes.
