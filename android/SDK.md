## Toolchain used for the supplied Android build

- OpenJDK 21 (Java code compiled to Java 8 bytecode; desugared by D8).
- Google Android SDK [repository manifest](https://dl.google.com/android/repository/repository2-3.xml), stable channel.
- [Platform android-35, revision 2](https://dl.google.com/android/repository/platform-35_r02.zip), manifest checksum (SHA-1) `0bb560a90a7a2cbd0dd8348224d518b638fe7949`.
- [Build Tools 35.0.0, Linux](https://dl.google.com/android/repository/build-tools_r35_linux.zip), manifest checksum (SHA-1) `2cfaa0bbb2336e9ec18ed3ecea84fa2e2af607bc`.
- aapt2 2.19-11948202, D8 8.6.2-dev, apksigner tool 0.9. Only official SDK programs are used to produce the Android package. These download checksums concern published build tools, not the APK's integrity; the deliverable uses SHA-256 and Android's signing schemes.
