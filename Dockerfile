FROM node:22-alpine

WORKDIR /app
COPY package.json LICENSE SKILL.md README.md ./
COPY bin ./bin
COPY src ./src

ENTRYPOINT ["node", "bin/slim-ctx.mjs", "--mcp"]
