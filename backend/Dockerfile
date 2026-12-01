FROM node:22-alpine AS builder

WORKDIR /app

# Install dependencies
COPY package*.json ./
COPY prisma ./prisma/
COPY prisma.config.* ./
RUN npm ci

# Copy source code and build
COPY tsconfig.json ./
COPY src ./src/
RUN npm run build
# Generate Prisma client
RUN npx prisma generate

# Production image
FROM node:22-alpine AS runner

WORKDIR /app

RUN apk add --no-cache openssl

# Copy built files and node_modules from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.* ./

EXPOSE 5000

ENV NODE_ENV=production

CMD ["npm", "start"]
