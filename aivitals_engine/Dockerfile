FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 libegl1 libgles2 \
    && rm -rf /var/lib/apt/lists/*
COPY aivitals_engine/requirements.txt /app/aivitals_engine/requirements.txt
RUN pip install --no-cache-dir -r /app/aivitals_engine/requirements.txt

COPY aivitals_engine /app/aivitals_engine
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=3).read()"

CMD ["uvicorn", "aivitals_engine.api.app:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
