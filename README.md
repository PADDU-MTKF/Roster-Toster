# Roster toster

**Roster toster** is a zero-backend, client-side shift schedule viewer and smart leave optimizer built for **GitHub Pages**. Upload any multi-page PDF, Excel (`.xlsx`, `.xls`), or CSV shift roster without fixed headers to inspect daily shift coverage, filter by team member or shift, and find optimal single or stacked leave days while keeping team and shift staffing strictly above **50%**.

---

## Features

- **Headerless PDF & Excel Parser:** Automatically extracts schedules from multi-page weekly PDFs (such as 3-shift rosters with `ON` / `OFF` / `-` transition markers) as well as Excel and CSV files directly in the browser.
- **Local Roster Persistence:** Saves your last uploaded roster in `localStorage` so revisiting the site lets you reopen it in one click.
- **Interactive Team & Shift Calendar:**
  - **All Team View:** Displays circular two-letter initials color-coded by shift (`General Shift`, `Second Shift`, `Night Shift`).
  - **Individual View:** Displays a circular status calendar (`ON` in green, `OFF` in red) with past dates grayed out and today's date highlighted.
  - **Full-Day Side Inspector:** Clicking any date displays everyone working across all shifts and everyone on week-off, along with live staffing coverage percentages.
- **Smart Leave Optimizer (`>50%` Coverage Guard):**
  - Supports blank-default leave balances, individual expiry dates, or a single common expiry date toggle.
  - Excludes past dates automatically and highlights **Single Days**, **Stacked with Off** (solid orange frame), and **Stacked Away from Off** (dashed teal frame).
- **Pure-Black AMOLED & Pure-White Light Themes:** Single-viewport desktop fit and zero-horizontal-scroll mobile layout.

---

## Project Structure

```text
├── index.html   # Main HTML layout, landing view, calendar grid, and leave modal
├── styles.css   # Pure-black AMOLED & pure-white Material 3 responsive styles
├── app.js       # PDF/Excel heuristic parsers, calendar renderer, and >50% leave optimizer
└── README.md    # Project overview and GitHub Pages deployment instructions
```

---

## Deploy Live on GitHub Pages

1. **Create a new repository** on GitHub (e.g., `roster-toster`).
2. **Upload the four files** (`index.html`, `styles.css`, `app.js`, and `README.md`) to the root of the `main` branch.
3. Open your repository on GitHub and go to **Settings → Pages**.
4. Under **Build and deployment**:
   - Set **Source** to **Deploy from a branch**.
   - Select **`main`** as the branch and **`/ (root)`** as the folder, then click **Save**.
5. Wait ~30–60 seconds and refresh the Pages settings screen—your live URL will appear at:
   ```text
   https://<your-github-username>.github.io/<repository-name>/
   ```

---

Developed by [Pradyumna P Rao](https://github.com/PADDU-MTKF)
