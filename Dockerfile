# Base stage for building the frontend and installing dependencies
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency manifests
COPY package*.json ./
COPY client/package*.json ./client/

# Install all dependencies (including devDependencies for Vite)
RUN npm install
RUN npm --prefix client install --include=dev

# Copy application source code
COPY . .

# Build the client React SPA into client/dist
RUN npm run build

# Production runner stage
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8000

# Copy root dependency files and install production dependencies only
COPY package*.json ./
RUN npm install --omit=dev

# Copy built frontend from builder stage
COPY --from=builder /app/client/dist ./client/dist

# Copy backend application source files
COPY server.js config.js ./
COPY controllers/ ./controllers/
COPY middlewares/ ./middlewares/
COPY models/ ./models/
COPY routes/ ./routes/
COPY services/ ./services/
COPY utils/ ./utils/
COPY constants/ ./constants/

EXPOSE 8000

CMD ["node", "server.js"]
