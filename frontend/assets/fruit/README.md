# Fruit drawings

The game draws every fruit from these files, so every device shows the same fruit.

- **What they are:** the Noto Emoji drawings of sixteen fruit, unchanged.
- **Where they came from:** https://github.com/googlefonts/noto-emoji, folder `2D/svg`, commit
  `3f09871afd5de7289104b2feb6192f5c196af32a`. Each file was `emoji_u<code>.svg` there and is named for its
  fruit here.
- **License:** Apache License, Version 2.0. `NOTICE.txt` is the notice that sat beside the drawings in that
  folder (its `LICENSE` file), unchanged. `LICENSE-APACHE-2.0.txt` is the license text.

| File | Noto file |
|---|---|
| `apple.svg` | `emoji_u1f34e.svg` |
| `banana.svg` | `emoji_u1f34c.svg` |
| `cherry.svg` | `emoji_u1f352.svg` |
| `coconut.svg` | `emoji_u1f965.svg` |
| `grapes.svg` | `emoji_u1f347.svg` |
| `green-apple.svg` | `emoji_u1f34f.svg` |
| `kiwi.svg` | `emoji_u1f95d.svg` |
| `lemon.svg` | `emoji_u1f34b.svg` |
| `lime.svg` | `emoji_u1f34b_200d_1f7e9.svg` |
| `mango.svg` | `emoji_u1f96d.svg` |
| `orange.svg` | `emoji_u1f34a.svg` |
| `peach.svg` | `emoji_u1f351.svg` |
| `pear.svg` | `emoji_u1f350.svg` |
| `pineapple.svg` | `emoji_u1f34d.svg` |
| `strawberry.svg` | `emoji_u1f353.svg` |
| `watermelon.svg` | `emoji_u1f349.svg` |

A fruit type's file is its name in lower case with spaces as hyphens (`src/lib/fruit-pictures.js`). Six of
these fruit are not in the game yet: green apple, mango, coconut, lemon, pear and lime.
