# Render deployment (Docker) for Playwright-based agent API
# This base image includes Chromium and OS deps for Playwright.
FROM mcr.microsoft.com/playwright:v1.50.1-jammy AS base

WORKDIR /app

# Install dependencies (including dev deps for build)
COPY package.json package-lock.json* ./
RUN npm install

# Copy source and build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Runtime
ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "dist/index.js"]
