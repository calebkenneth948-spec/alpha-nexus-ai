FROM node:24-bookworm-slim AS web
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 ALPHA_PREVIEW=0 ALPHA_COOKIE_SECURE=1 ALPHA_DATA_DIR=/var/lib/alpha
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && groupadd -r alpha && useradd -r -g alpha alpha && install -d -o alpha -g alpha /var/lib/alpha
ARG ALPHA_SEED_OPEN_EQUITIES=0
COPY backend/seed.py backend/seed.py
RUN if [ "$ALPHA_SEED_OPEN_EQUITIES" = "1" ]; then python -m backend.seed --download-equities /app/data/equities.json.gz; fi
COPY --chown=alpha:alpha backend backend
COPY --chown=alpha:alpha --from=web /build/dist frontend/dist
USER alpha
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:'+__import__('os').environ.get('PORT','3000')+'/api/health', timeout=3)"
CMD ["python","-m","backend.runtime"]
