# zsh-autosuggestions for Workbench shells

`zsh-autosuggestions.zsh` is [zsh-users/zsh-autosuggestions](https://github.com/zsh-users/zsh-autosuggestions)
v0.7.1, unchanged: the built file from the release tag's archive
(`https://github.com/zsh-users/zsh-autosuggestions/archive/refs/tags/v0.7.1.tar.gz`,
sha256 `0df7affff21cd87ed298e6a3970ed08a1dd66a6efa676454ee5b091ad503badf`; the file itself
sha256 `eec7ba8f7a71414ace0ea0fab0908d005b24cf65d83b169c0ff97815d3cfc51a`). MIT: `LICENSE-zsh-autosuggestions`.

`workbench_assets.sh` puts it in the Workbench's folder (`workbench/zsh/`). A Workbench zsh sources it after
the person's own `.zshrc` (agents.cc, kZshRc), unless they load it themselves (oh-my-zsh, a plugin
manager, Homebrew's copy) or set `MERIDIAN_NO_AUTOSUGGEST=1`: a suggestion from history appears as
they type, → takes it, as upstream.

To update: download the new tag's archive, check the file, replace it, and change the version and
hashes here and in THIRD_PARTY_NOTICES.md.
