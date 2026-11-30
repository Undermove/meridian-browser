# ClusterFuzzLite build image for the Jazzer.js fuzz targets in fuzz/ (see fuzz/README.md).
# Ubuntu 24.04, see project.yaml. Pinned by digest; Dependabot (docker, /.clusterfuzzlite) proposes new ones.
FROM gcr.io/oss-fuzz-base/base-builder-javascript:ubuntu-24-04@sha256:b80927aaf84f7d0437f0678f010e3be58766258f5efe3d6cf907cd7a6e0b3889
COPY . $SRC/meridian
WORKDIR $SRC/meridian
COPY .clusterfuzzlite/build.sh $SRC/
