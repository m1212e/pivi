# Raspberry Pi OS's Chromium patches for the Pi 4's hardware H.264 decoder,
# from github.com/RPi-Distro/chromium (debian/patches/rpi, pios/trixie), used by
# nix/raspberry-pi.nix. Their sixth, v4l2-stateful-fix-instance-counting, is
# upstream since Chromium 157.
[
  # Turns the V4L2 decoder on by default, the same as AcceleratedVideoDecoder.
  ./enable-AcceleratedVideoDecodeLinux.patch
  # bcm2835-codec runs out of firmware memory past two decoders.
  ./v4l2-stateful-limit-instances.patch
  # Hides the stateless HEVC decoder, which only ChromeOS can drive.
  ./v4l2-do-not-advertise-stateless-codecs.patch
  # Lets the GPU process open /dev/video10 with its sandbox on.
  ./v4l2-sandbox-allow-decoder-devices.patch
  # A looping video froze at the end of every clip.
  ./v4l2-stateful-rearm-poll-after-pollerr.patch
]
