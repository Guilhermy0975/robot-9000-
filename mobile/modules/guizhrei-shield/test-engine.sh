#!/usr/bin/env bash
# Testa o motor Kotlin fora do Android (precisa do kotlinc instalado:
#   https://kotlinlang.org/docs/command-line.html )
set -euo pipefail
cd "$(dirname "$0")"
kotlinc android/src/main/java/expo/modules/guizhreishield/SpamEngine.kt engine-test/SpamEngineTest.kt \
  -include-runtime -d /tmp/guizhrei-engine-test.jar
java -jar /tmp/guizhrei-engine-test.jar
