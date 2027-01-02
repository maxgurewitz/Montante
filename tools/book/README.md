What the book look is drawn with. All of it is numpy, scipy, numba and Pillow, run from this folder.

- `python3 binding.py ../../src/book` makes the paper and the woodcut ornaments. `sets.py` says which family belongs to which page, and `bosses.py` has those of the bosses; `src/book/book.css` gives them out.
- `python3 title_page.py cast ../../src/book/title.webp wide 62` engraves the title page.
- `python3 burin.py cast cyclops out.png 1200` engraves one figure by itself.
- `fonts.py` cuts the fonts down.

`cast` has the fighter and the four bosses as the game shows them: `-c` is the picture, and `-z` the distance from the camera. Red is its high byte and green its low one, of 16 metres; blue is set where there is nothing. `burin.py` has how many pixels of each make a metre.
