# VerschenkMap

A map-based web application for discovering and sharing free items in your neighborhood, inspired by the German practice of *Zu Verschenken*.

People often leave usable furniture, books, appliances, and other objects outside for anyone to take. But unless you happen to walk past at the right time, you might never know they're there.

VerschenkMap explores a simpler way to connect these free items with people nearby.

## What I'm Building

A location-based platform where users can:

- Explore available free items on an interactive map.
- Search and filter items by category and location.
- Post individual items with photos and pickup details.
- Upload one photo and use AI to identify multiple objects and suggest listing details.
- Post collections as surprise groups without describing every object.
- Choose whether to display their identity when posting.
- Mark collected items as taken.
- Send a thank-you message to the person who shared an item.

Two-way messaging is planned for a later stage.

## Tech Stack

**Current foundation**
- Vue 3
- TypeScript
- Vite
- Lucide icons (`@lucide/vue`)
- Leaflet with OpenStreetMap tiles for the interactive map
- ESLint and Prettier

**Planned integrations**
- Pinia for shared application state where needed
- Supabase for PostgreSQL, authentication, and image storage
- A server-side TypeScript function for AI image analysis

The application follows a modular, feature-based architecture, with a focus on maintainability, accessibility, and performance.

## Project Status

**In development.**

The Vue application foundation is established. Product features and integrations are being implemented incrementally.

## Running Locally

Requirements: A Node.js version supported by the project's `package.json` and npm.

```bash
npm install
npm run dev
```

Other available commands:

```bash
npm run type-check
npm run lint
npm run format:check
npm run build
```

## Documentation

Technical decisions and project requirements are documented in the [`docs/`](./docs) directory.

---

Built as a hands-on frontend and full-stack engineering project.