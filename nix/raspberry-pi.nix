nixos-hardware:
{ lib, pkgs, ... }:

# The Raspberry Pi image (flake.nix): nix/aarch64.nix on Raspberry Pi's own
# kernel instead of mainline, for hardware video decoding in the browser.
#
# Mainline has none of the Pi's video decoders yet. With Raspberry Pi's kernel
# the Pi 4 decodes H.264 up to 1080p in hardware through bcm2835-codec
# (/dev/video10), which Raspberry Pi OS's own Chromium (nix/rpi-chromium.nix)
# drives with its V4L2 decoder. VP9 and AV1 have no hardware
# decoder on any Pi, and the Pi 5 has none for H.264 at all, so there this
# image only differs in its kernel. That is why the codec preference
# (src/lib/playback/codecs.ts) asks apps for H.264.
{
  # bcm2711_defconfig, the 64-bit kernel Raspberry Pi OS boots the Pi 3, 4 and
  # 5 with. Not in any binary cache, CI compiles it (.github/workflows/image.yml).
  boot.kernelPackages = lib.mkForce (
    pkgs.linuxPackagesFor (
      pkgs.callPackage "${nixos-hardware}/raspberry-pi/common/kernel.nix" { rpiVersion = 4; }
    )
  );

  # The firmware's own device tree matches this kernel, nix/aarch64.nix only
  # replaces it because mainline needs its own.
  boot.loader.generic-extlinux-compatible.useGenerationDeviceTree = lib.mkForce false;

  services.pivi.kiosk = {
    chromiumPackage = pkgs.callPackage ./rpi-chromium.nix { };
    # Raspberry Pi's build has the V4L2 decoder on already, and no Pi has
    # VA-API, so none of the default features apply.
    chromiumFeatures = [ ];
  };
}
