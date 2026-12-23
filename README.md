# MRP Control Tower

A browser-only material planning snapshot dashboard. Import an Excel or CSV
snapshot to calculate material requirements, filter rows, record temporary
follow-up actions, and export the current view.

The public preview is static: it has no Express server, API, OAuth sign-in, or
database. Imported planning files are parsed in the browser and are not sent to
a server or persisted. The public build starts empty and includes no example
planning rows.

## Run locally

```sh
pnpm install
pnpm dev
```

## Deploy

GitHub Actions builds this app and deploys `dist/` to GitHub Pages whenever
`main` is updated. The workflow sets the project base path for the public site.
