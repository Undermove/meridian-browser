# ClusterFuzzLite build image for the Jazzer.js fuzz targets in fuzz/ (see fuzz/README.md).
# Ubuntu 24.04, see project.yaml. Pinned by digest; Dependabot (docker, /.clusterfuzzlite) proposes new ones.
FROM gcr.io/oss-fuzz-base/base-builder-javascript:ubuntu-24-04@sha256:8fba2b2d6e557f18ba2c33caaf8d510bc6c18550f3165f176b9f9058b0c3b9b8
COPY . $SRC/meridian
WORKDIR $SRC/meridian
COPY .clusterfuzzlite/build.sh $SRC/
