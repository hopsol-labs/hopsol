#!/bin/zsh
# Builds the program the way it is deployed: the v3 format, from a clean folder so old results are never reused.
# scripts/build.sh        -> target/live/hopsol.so
set -e; cd "$(dirname "$0")/.."
CARGO_TARGET_DIR="$PWD/target/v3" cargo build-sbf --manifest-path programs/hopsol/Cargo.toml --tools-version v1.59 --arch v3 --sbf-out-dir target/live
CARGO_TARGET_DIR="$PWD/target/v3" cargo build-sbf --manifest-path programs/mock-swap/Cargo.toml --tools-version v1.59 --arch v3 --sbf-out-dir target/live   # fake Jupiter, for tests only
stat -f "%z bytes" target/live/hopsol.so; shasum -a 256 target/live/hopsol.so
# The Rattle version, which is the one on mainnet -> target/launch/named.so
(cd programs/hopsol-rat && cargo build-sbf --arch v3 --tools-version v1.59)
mkdir -p target/launch; cp programs/hopsol-rat/target/deploy/hopsol_rat.so target/launch/named.so; shasum -a 256 target/launch/named.so
