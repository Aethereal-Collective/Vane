# Build from the repository root: docker build -f services/keeper/Dockerfile .
# Needs ALLOCATOR_SECRET at run time. Never pass it as a build argument.
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/services/keeper
COPY services/keeper/package.json services/keeper/package-lock.json ./
RUN npm ci
COPY services/keeper/tsconfig.json services/keeper/run.sh ./
COPY services/keeper/src ./src
COPY scripts/fresh_deployment.json /app/scripts/
USER node
CMD ["sh", "run.sh", "--live"]
