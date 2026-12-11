# Multi-stage Dockerfile for ViCockpit (Container/Server Build)
# Uses nokeyring build variant for minimal dependencies

FROM golang:1.26-bookworm AS builder

WORKDIR /build

# Copy go mod files
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build arguments for version information
ARG VERSION=dev
ARG COMMIT=unknown
ARG DATE=unknown

# Build with nokeyring tag (no CGO, no keyring dependencies)
# Version information is injected via ldflags
RUN CGO_ENABLED=0 go build -tags nokeyring \
    -ldflags="-s -w -X main.version=${VERSION} -X main.commit=${COMMIT} -X main.date=${DATE}" \
    -o vicockpit .

# Runtime stage - minimal image
FROM debian:bookworm-slim

# Install ca-certificates for HTTPS API calls
# Note: tzdata no longer needed - embedded via time/tzdata import
RUN apt-get update && \
    apt-get install -y ca-certificates && \
    rm -rf /var/lib/apt/lists/*

# Set default timezone to Europe/Berlin (can be overridden with TZ env var)
ENV TZ=Europe/Berlin

# Create non-root user (UID 1000 as in ViEventLog, so existing volumes stay writable)
RUN useradd -m -u 1000 -s /bin/bash vicockpit

# Create config directory
RUN mkdir -p /config && chown vicockpit:vicockpit /config

WORKDIR /app

# Copy binary from builder
COPY --from=builder /build/vicockpit /app/vicockpit

# Set ownership
RUN chown vicockpit:vicockpit /app/vicockpit

# Switch to non-root user
USER vicockpit

# Expose default port
EXPOSE 5000

# Volume for config file storage (when using CREDENTIAL_STORAGE=file)
VOLUME ["/config"]

# Environment variables (can be overridden)
ENV BIND_ADDRESS=0.0.0.0:5000
ENV VICARE_CONFIG_DIR=/config

# Run the application
CMD ["/app/vicockpit"]
