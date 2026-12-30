# ClusterFuzzLite build image for the Jazzer.js fuzz targets in fuzz/ (see fuzz/README.md).
# Ubuntu 24.04, see project.yaml. Pinned by digest; Dependabot (docker, /.clusterfuzzlite) proposes new ones.
FROM gcr.io/oss-fuzz-base/base-builder-javascript:ubuntu-24-04@sha256:06748ef2b07334ad2e40e0d20295b17501c9280601b792d62dcc26d6c1374648
COPY . $SRC/meridian
WORKDIR $SRC/meridian
COPY .clusterfuzzlite/build.sh $SRC/
