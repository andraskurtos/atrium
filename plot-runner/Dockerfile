FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=Agg \
    MPLCONFIGDIR=/tmp/mpl \
    HOME=/tmp \
    XDG_CACHE_HOME=/tmp/.cache

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY plot_runner.py .

RUN useradd --create-home --no-log-init --uid 10001 runner \
    && chown -R runner:runner /app

USER runner

EXPOSE 8090

CMD ["python", "plot_runner.py"]
