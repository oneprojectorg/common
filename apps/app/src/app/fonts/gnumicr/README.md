# GnuMICR

An E-13B (MICR) font: the digits 0 to 9 and the four control symbols. The paper
ballot sheet sets the sheet number in it so that a reader can recognize the
digits.

- **Author**: Eric Sandeen
- **Version**: 0.30 (font version 000.300)
- **Upstream**: `http://sandeen.net/GnuMICR/download/GnuMICR-0.30.tar.gz`
- **Copy used**: the Internet Archive capture of that URL,
  `https://web.archive.org/web/20070106015053id_/http://sandeen.net:80/GnuMICR/download/GnuMICR-0.30.tar.gz`
  (SHA-256 `4c485361e07e1eb0e09524726bf3d08a0e268dc41c6810dba49a5b45cbe432db`).
  The upstream host did not serve the file on 2026-12-03.
- **License**: GNU General Public License, version 2 or any later version.
  `GnuMICR.raw` states: "either version 2 of the License, or (at your option)
  any later version". `COPYING` is the license text from the release.

## Files

| File              | What it is                                                |
| ----------------- | --------------------------------------------------------- |
| `GnuMICR.ttf`     | The font the app serves. Unchanged from the release.      |
| `GnuMICR.raw`     | The source of the font. The license requires it with the font. |
| `COPYING`         | The license text. Unchanged from the release.             |
| `README.upstream` | The `README` of the release, with the author's notes.     |

The release also has `GnuMICR.otf`. Chromium rejects that file ("OTS parsing
error"), so the app serves the TrueType file. Its advances, heights and
vertical metrics are the same as in `GnuMICR.afm` of the release.

## Metrics

1000 units to the em. Each digit advances 751 units and is 702 units high, with
no descent. At a font size of `0.125 in / 0.751` the pitch is 8 characters to
the inch and the height is 0.117 in, as E-13B specifies.
`ballotSheetGeometry.ts` holds these numbers.
