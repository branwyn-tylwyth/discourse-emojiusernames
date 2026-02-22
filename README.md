# discourse-emojiusernames

A Discourse theme component that renders `:emoji_name:` patterns in user display names as actual emoji images, and adds an emoji picker to the name field in user preferences.

## What it does

**Rendering** — Anywhere Discourse shows a user's display name (post headers, user cards, profile pages), `:emoji_name:` patterns are replaced with inline emoji images. For example, a display name of `Branwyn :sparkles:` renders as `Branwyn ✨`.

**Emoji picker** — On the user preferences page, typing `:` in the Name field opens an autocomplete dropdown with searchable emoji suggestions. Arrow keys navigate, Enter or click selects, Escape closes.

## Why display name, not username

Discourse's username validator only allows `[a-zA-Z0-9._-]` — colons are not permitted. The "Name" (display name) field has no such restriction. Set your emoji there; the `@handle` stays plain text.

## Installation

1. Zip the repository folder:
   ```
   zip -r discourse-emojiusernames.zip discourse-emojiusernames/
   ```
2. In your Discourse admin panel: **Customize → Themes → Install → From your device**
3. Upload the zip and enable the component on your active theme.

## Notes

- Uses the site's configured emoji set (`emoji_set` site setting).
- Invalid emoji names (no matching image) are silently hidden.
- The emoji picker uses Discourse's bundled `emojiSearch` from `pretty-text/emoji`, with a `/emojis.json` fetch as fallback.
