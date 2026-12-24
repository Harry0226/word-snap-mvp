# 柏老师中英语音包

`docs/` 是网页源码。官方版是默认选项。柏老师版复用伙伴岛金币，单词带读和磨耳朵共享一个 5000 金币的永久兑换记录。兑换记录和选项随本机学习备份保存。预览可免费听示例词。选择后两个模式都会依次播放该词的英文录音和当前单元的中文释义，任一段缺失都会提示，避免自动切回其他音色。

## 生成与核验

使用配置了 Qwen3-TTS 0.6B 8bit 的 VoiceClone 虚拟环境、Node.js 和 FFmpeg。参考录音及其对应转写只放在本机。默认转写文件为忽略提交的 `output/bai/reference.txt`。使用和参考音频中 `prepare_clip` 选段一致的文字。下例沿用当前本机目录。

```sh
engine="$HOME/Documents/ChatGPT/Finalexam-review/VoiceClone"
node tools/bai_inventory.js
"$engine/.venv/bin/python" tools/build_bai_voice.py \
  --engine "$engine" --reference "$HOME/Desktop/柏老师语音包.mp3" \
  --beautiful "$engine/outputs/柏老师-双语慢读版/Beautiful.wav" \
  --batch 16 --mirror "$PWD/word-snap-mvp/audio/bai-v1"
npm run sync
"$engine/.venv/bin/python" tools/verify_bai_voice.py
```

- 词表以 `docs/word-data/builtin-manifest.js` 中的学习阶段为准，包含各单元不同的中文义项。英文复用现有单词规范化规则，中文按清理后的释义去重。相同音频只生成一次。
- 生成工具仅补齐缺失的 MP3。更换参考音色时请先另存旧包，并为新包使用独立的资源路径和缓存版本。语音原件、模型、参考转写和学习数据均不属于网站发布物。
- `audio/bai-v1/catalog.json` 用于网页和 APK。直接双击本地 `index.html` 时浏览器读取同步生成的 `catalog.js`。网页按需缓存，断网后仅能播放已经缓存完整的词组。Android 1.7 标准版内置试听，首次播放时下载并校验其他录音。完整版内置全部录音。
- `output/bai/verification.json` 给出解码、文件一致性和每个阶段的覆盖结果。时长离群项需要抽听复核。解码通过无法证明发音完全准确。
- 同步额外的本机部署目录时可设置 `WORD_SNAP_MIRROR` 后运行 `node tools/sync_web_bundle.js`，然后用相同环境变量执行 `npm run check:sync`。该操作会覆盖目录内同名网页和录音。
- 新 APK 的本地构建和签名见 [Android 说明](android/README.md)。构建后为核验命令附加 `--apk output/android/word-snap-bai.apk`。1.7 标准版与完整版沿用旧版的签名、包名和存储源。
- `npm test` 和 `node tools/browser_smoke_check.js` 检查网页。用本机静态服务器运行网站后，设置 `WORD_SNAP_URL` 及 Playwright 的 `NODE_PATH` 并运行 `node tools/check_bai_voice.js`，可在临时浏览器内验证试听、余额、并发兑换、两个模式实际播放和备份恢复。
