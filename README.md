# Oslari

A visual tool for rewriting Git history.

## Prerequisites

- [Node.js](https://nodejs.org/) (v18 or later recommended)
- [Git](https://git-scm.com/)

## Getting Started

```bash
# Install dependencies
npm install

# Run the app
npm start
```

## Development

```bash
# Run in development mode (with hot reload for renderer)
npm run dev
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm install` | Install dependencies |
| `npm start` | Compile and run the app |
| `npm run dev` | Run in development mode with hot reload |
| `npm test` | Run unit tests |
| `npm run test:e2e` | Run end-to-end tests |
| `npm run build` | Build distributable for current platform |
| `npm run build:win` | Build Windows installer |
| `npm run build:mac` | Build macOS DMG |
| `npm run build:linux` | Build Linux AppImage |

## Tech Stack

- [Electron](https://www.electronjs.org/) - Desktop app framework
- [React](https://react.dev/) - UI library
- [TypeScript](https://www.typescriptlang.org/) - Type safety
- [Vite](https://vitejs.dev/) - Frontend build tool
- [simple-git](https://github.com/steveukx/git-js) - Git operations

## License

MIT
