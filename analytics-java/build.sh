#!/usr/bin/env bash
# Builds build/iaf-analytics.jar with plain javac (Linux/macOS/WSL)
set -e
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/classes
javac -encoding UTF-8 --release 17 -d build/classes $(find src -name "*.java")
printf "Main-Class: in.gov.iaf.analytics.Engine\n" > build/manifest.txt
jar cfm build/iaf-analytics.jar build/manifest.txt -C build/classes .
echo "Built build/iaf-analytics.jar"; java -jar build/iaf-analytics.jar --version
