FROM node:20-alpine AS builder

WORKDIR /app

ARG VITE_ACCOUNTS_API_URL=http://localhost:8081
ARG VITE_GIS_API_URL=http://localhost:8082
ARG VITE_DB_API_URL=http://localhost:8083
ARG VITE_CREDIT_API_URL=http://localhost:8089

ENV VITE_ACCOUNTS_API_URL=ENV VITE_GIS_API_URL=ENV VITE_DB_API_URL=ENV VITE_CREDIT_API_URL=
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:alpine AS production

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
