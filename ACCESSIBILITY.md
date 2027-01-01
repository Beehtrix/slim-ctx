# Accessibility Statement

`slim-ctx` aims to stay usable across terminals, screen readers, keyboard-only
workflows, and the web playground at
<https://greatjack12.github.io/slim-ctx/>.

## Supported Environments

- **CLI & MCP server:** Node.js 20+ on Windows, macOS, and Linux. Output is
  plain UTF-8 text with `NO_COLOR=1` passed to wrapped child processes, so it
  works cleanly with terminal screen readers and high-contrast themes. Set
  `NO_COLOR=1` to also strip terminal escape sequences when displaying saved
  output with `slim-ctx expand`. The saved raw log is unchanged; explicit
  `--raw` output remains unmodified unless `--redact` is requested.
- **Web playground (`index.html`):** Modern desktop and mobile browsers.

## What We Support

- Plain-text, structured summaries (token counts, exit codes, and format names)
  without relying on color alone to convey meaning.
- Semantic HTML controls, `aria-label` attributes, and visible keyboard focus
  styles (`:focus-visible`) on the web playground's tabs, format selector, and
  token-budget input.
- Copy actions and live compression updates that work without mouse-only
  interactions.

## Known Limitations

- The README benchmark chart (`assets/side-by-side.svg`) is a static SVG
  summary; the equivalent data is also available as plain text via
  `npm run bench`.
- Very large outputs in the web playground update after a short debounce and may
  not yet announce live region updates (`aria-live`) cleanly in every screen
  reader.

## Reporting Accessibility Barriers

If you run into a barrier in the CLI output, documentation, or web playground,
please open an issue at <https://github.com/GreatJack12/slim-ctx/issues/new>
describing the tool/browser/screen reader you use and what got in the way.
