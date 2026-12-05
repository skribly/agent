#!/bin/bash
# After-remove script of the Skribly Agent deb and rpm packages, used in place of electron-builder's own.
# It takes away the /usr/bin command link and the AppArmor profile only when the package is removed, never when it
# is upgraded: rpm runs the old package's %postun after the new package's %post, with "$1" = 1, and dpkg runs the old
# postrm with "upgrade". Without this guard an rpm update removed the link the new version had just made.
case "$1" in
  upgrade | failed-upgrade | abort-upgrade | [1-9]*) exit 0 ;;
esac

if type update-alternatives >/dev/null 2>&1; then
  update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}' || true
fi
if [ -L '/usr/bin/${executable}' ] && [ ! -e '/usr/bin/${executable}' ]; then
  rm -f '/usr/bin/${executable}'
fi

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'
if [ -f "$APPARMOR_PROFILE_DEST" ]; then
  if apparmor_status --enabled >/dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$APPARMOR_PROFILE_DEST" || true
    fi
  fi
  rm -f "$APPARMOR_PROFILE_DEST"
fi
exit 0
