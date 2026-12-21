FROM ubuntu:24.04 AS runtime
ENV DEBIAN_FRONTEND=noninteractive PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH="/venv/bin:${PATH}"
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3-venv ca-certificates curl fonts-dejavu-core libxtst6 libasound2t64 libxi6 libxrender1 libxext6
RUN curl -fsSL --retry 3 https://github.com/Audiveris/audiveris/releases/download/5.11.0/Audiveris-5.11.0-ubuntu24.04-x86_64.deb -o /tmp/audiveris.deb \
    && echo 'f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3  /tmp/audiveris.deb' | sha256sum -c - \
    && dpkg-deb -x /tmp/audiveris.deb / \
    && ln -s "$(find /opt -iname audiveris -type f -path '*/bin/*' | head -1)" /usr/local/bin/omr-cli \
    && test -x /usr/local/bin/omr-cli \
    && rm -f /tmp/audiveris.deb && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN python3 -m venv /venv && pip install --no-cache-dir -r requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends libgtk-3-0t64 && rm -rf /var/lib/apt/lists/*
ENV JAVA_TOOL_OPTIONS="-Djava.awt.headless=true -Xmx2g -XX:ActiveProcessorCount=4" OMR_BIN=/usr/local/bin/omr-cli
# Audiveris 5.11 requests OEM_TESSERACT_ONLY. Ubuntu's LSTM-only models
# let note export succeed silently without any words. Pin the dual models.
ENV TESSDATA_PREFIX=/opt/tessdata
RUN mkdir -p "$TESSDATA_PREFIX" && cd "$TESSDATA_PREFIX" \
    && curl -fsSL --retry 3 https://raw.githubusercontent.com/tesseract-ocr/tessdata/4.1.0/deu.traineddata -o deu.traineddata \
    && echo '896b3b4956503ab9daa10285db330881b2d74b70d889b79262cc534b9ec699a4  deu.traineddata' | sha256sum -c - \
    && curl -fsSL --retry 3 https://raw.githubusercontent.com/tesseract-ocr/tessdata/4.1.0/eng.traineddata -o eng.traineddata \
    && echo 'daa0c97d651c19fba3b25e81317cd697e9908c8208090c94c3905381c23fc047  eng.traineddata' | sha256sum -c -
USER ubuntu
RUN omr-cli -help
COPY *.py ./
EXPOSE 8000
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000"]
FROM runtime AS tests
USER root
RUN pip install --no-cache-dir httpx==0.28.1 pytest==8.4.2
USER ubuntu
COPY tests ./tests
CMD ["python","-m","pytest","-q","-p","no:cacheprovider","tests"]
FROM runtime AS service
