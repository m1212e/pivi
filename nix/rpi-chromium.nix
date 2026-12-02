# Raspberry Pi OS's own Chromium, for the Raspberry Pi image (nix/raspberry-pi.nix).
# It carries Raspberry Pi's patches for the Pi 4's hardware H.264 decoder (the
# V4L2 decoder switched on, the decoder device let through the GPU sandbox,
# fixes for bcm2835-codec hangs). Building nixpkgs' Chromium with them takes
# longer than a CI runner may run, so this repackages their prebuilt arm64
# build instead, the way nixpkgs repackages Google Chrome.
#
# To update, take the version from the chromium entry in
# https://archive.raspberrypi.com/debian/dists/trixie/main/binary-arm64/Packages.gz
# and refresh both hashes.
{
  lib,
  stdenv,
  fetchurl,
  makeWrapper,
  patchelf,
  addDriverRunpath,
  binutils,

  alsa-lib,
  at-spi2-core,
  cairo,
  cups,
  dav1d,
  dbus,
  double-conversion,
  expat,
  flac,
  fontconfig,
  freetype,
  gcc-unwrapped,
  glib,
  gtk3,
  harfbuzz,
  lcms2,
  libdrm,
  libgbm,
  libglvnd,
  libjpeg_turbo,
  libopus,
  libpulseaudio,
  libx11,
  libxcb,
  libxcomposite,
  libxdamage,
  libxext,
  libxfixes,
  libxkbcommon,
  libxrandr,
  linuxPackages,
  minizip,
  nspr,
  nss,
  openh264,
  openjpeg,
  pango,
  pciutils,
  systemdLibs,
  vulkan-loader,
  wayland,
  zlib,
  zstd,
}:

let
  # Only top-level in some nixpkgs revisions. Kernel independent either way.
  inherit (linuxPackages.nvidia_x11.settings) libXNVCtrl;

  version = "156.0.8078.114";
  debVersion = "1:${version}-1~deb13u1+rpt1";
  deb =
    name: hash:
    fetchurl {
      # Debian's `~` and `:` aren't allowed in store names.
      name = "rpi-${name}.deb";
      url = "https://archive.raspberrypi.com/debian/pool/main/c/chromium/${name}_${lib.removePrefix "1:" debVersion}_arm64.deb";
      inherit hash;
    };

  # Linked against or opened at runtime.
  libraries = [
    alsa-lib
    at-spi2-core
    cairo
    cups
    dav1d
    dbus
    double-conversion
    expat
    flac
    fontconfig
    freetype
    gcc-unwrapped.lib
    glib
    gtk3
    harfbuzz
    lcms2
    libdrm
    libgbm
    libglvnd
    libjpeg_turbo
    libopus
    libpulseaudio
    libx11
    libxcb
    libxcomposite
    libxdamage
    libxext
    libxfixes
    libxkbcommon
    libXNVCtrl
    libxrandr
    minizip
    nspr
    nss
    openh264
    openjpeg
    pango
    pciutils
    systemdLibs
    vulkan-loader
    wayland
    zlib
    zstd
  ];
in
stdenv.mkDerivation {
  pname = "rpi-chromium";
  inherit version;

  srcs = [
    (deb "chromium" "sha256-KJhHw2tQ0fusHx9rdJrJzCfn6iJcSUA5zoxvcYVlRC8=")
    (deb "chromium-common" "sha256-ycy7CkKuW4MZOlYK6OhLxB5Tw+LgIl5o4wwEsrwW0To=")
  ];

  nativeBuildInputs = [
    makeWrapper
    patchelf
  ];

  unpackPhase = ''
    runHook preUnpack
    for src in $srcs; do
      ${lib.getExe' binutils "ar"} x $src
      tar xf data.tar.*
      rm data.tar.* control.tar.* debian-binary
    done
    runHook postUnpack
  '';

  installPhase = ''
    runHook preInstall

    mkdir -p $out/lib $out/bin
    cp -a usr/lib/chromium $out/lib/chromium

    # nixpkgs' loader finds the Pi's Vulkan driver, the bundled one wouldn't.
    rm $out/lib/chromium/libvulkan.so.1
    ln -s ${lib.getLib vulkan-loader}/lib/libvulkan.so.1 $out/lib/chromium/libvulkan.so.1

    # Debian names some libraries differently than nixpkgs. openh264 2.6 is
    # .so.8 there, .so.7 here, and Chromium only uses it to encode WebRTC calls.
    mkdir -p $out/lib/compat/gbm
    ln -s ${lib.getLib openh264}/lib/libopenh264.so.7 $out/lib/compat/libopenh264.so.8

    # Raspberry Pi's sandbox patch lets the GPU process load GBM backends from
    # the `gbm` directory next to wherever libgbm was loaded from. On NixOS the
    # backend is Mesa's, in the driver directory, so libgbm is loaded from here
    # instead, next to a `gbm` that links to it, and told to look there. The
    # path libgbm then opens is exactly the one the sandbox allows.
    ln -s ${lib.getLib libgbm}/lib/libgbm.so.1 $out/lib/compat/libgbm.so.1
    ln -s ${addDriverRunpath.driverLink}/lib/gbm/dri_gbm.so $out/lib/compat/gbm/dri_gbm.so

    # The driver directory last, ANGLE and Vulkan open the GPU driver from there.
    rpath=$out/lib/compat:${lib.makeLibraryPath libraries}:${addDriverRunpath.driverLink}/lib
    for elf in $out/lib/chromium/chromium $out/lib/chromium/chrome_crashpad_handler; do
      patchelf --set-interpreter ${stdenv.cc.bintools.dynamicLinker} $elf
    done
    for elf in $out/lib/chromium/chromium $out/lib/chromium/chrome_crashpad_handler $out/lib/chromium/*.so; do
      patchelf --set-rpath "\$ORIGIN:$rpath" $elf
    done

    makeWrapper $out/lib/chromium/chromium $out/bin/chromium \
      --prefix LD_LIBRARY_PATH : "$rpath" \
      --set GBM_BACKENDS_PATH $out/lib/compat/gbm

    runHook postInstall
  '';

  # The binaries come stripped, and their search paths are set above.
  dontStrip = true;
  dontPatchELF = true;

  # Fails the build when a library the binary needs isn't found.
  doInstallCheck = true;
  installCheckPhase = ''
    $out/bin/chromium --version | grep -F ${version}
  '';

  meta = {
    description = "Raspberry Pi OS's Chromium, with hardware video decoding on the Pi 4";
    homepage = "https://github.com/RPi-Distro/chromium";
    license = lib.licenses.bsd3;
    platforms = [ "aarch64-linux" ];
    mainProgram = "chromium";
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
}
