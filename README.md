# OpenRouter Model Analysis

Static analysis site for the collected OpenRouter model catalog.

## Repository layout

- `index.html`, `app.js`, `styles.css`: static frontend
- `data/openrouter_models.json`: raw collected OpenRouter dataset
- `data/openrouter_models_derived.json`: frontend-friendly derived dataset
- `scripts/build_openrouter_analysis_data.py`: rebuilds the derived dataset from the raw dataset
- `tests/test_openrouter_analysis_data.py`: verifies the derived dataset builder

## Rebuild the derived dataset

```bash
cd /Users/superone77/Projects/ScreenAI/openrouter-model-analysis
python3 scripts/build_openrouter_analysis_data.py
```

## Run locally

This page uses `fetch()` to load `./data/openrouter_models_derived.json`, so serve it over HTTP.

```bash
cd /Users/superone77/Projects/ScreenAI/openrouter-model-analysis
python3 -m http.server 4173
```

Then open:

- `http://127.0.0.1:4173`

## Publish to GitHub Pages

Because the site is fully static and uses relative paths, it can be published directly from the repository root with GitHub Pages.

Recommended settings:

- branch: `main`
- folder: `/ (root)`

The `.nojekyll` file is included so GitHub Pages serves the site as plain static files without Jekyll processing.
