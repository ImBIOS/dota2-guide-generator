# Install the guides

1. Close Dota 2 and exit Steam. Run the installer from this repository on the machine where you use Steam.

   ```sh
   python3 publisher/install.py --dry-run
   python3 publisher/install.py
   ```

2. If Steam or the account is ambiguous, rerun with `--steam-root` and `--account`. Use `--zip` to install a previously downloaded release instead.
3. Relaunch Steam and Dota 2. Open **Heroes → Guides**, select a hero, and look for the position 4 and 5 guide titles listed in the release manifest. You can also check the hero's guide browser from the in-game shop in a demo or lobby.

The installer places `.build` files in `Steam/userdata/<account>/570/remote/guides`. The installer preserves edited, unmanaged, and published guides. A full release archives unchanged guides from previous installs when their hero-role pair is absent. Archives are under `570/dota2-guide-generator/archive`.

## Publish to the Steam Workshop

Open the local guide in Dota 2's guide editor. Select **Publish** when the game offers it and choose the visibility under your own Steam account. Dota assigns the Workshop ID, creator ID, and publication time. Release files have zero values for those fields because GitHub only distributes the unpublished guides.

If the local guide opens in the picker but the editor offers no Publish action, try saving your own copy in the editor, then publish that copy. The exact labels can depend on the Dota client. The installer requires no Steam password or browser cookies.
