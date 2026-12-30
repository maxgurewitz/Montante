# Context-dependent attack animations: prior art

Reference for giving the swordsman more varied attacks. The goal is that the attack you see depends on where the enemies are, what you did last, and whether you are chaining out of another move. Today's strokes stay as the defaults. Nothing here is a decision yet.

Researched December 2026.

## How far to trust this

- **The sources were read as search excerpts, not in full.** The research environment blocks most websites, so every fact below comes from the text a search returned for the linked page. Open the link before relying on a detail or repeating a quote. Where a search merged several reviews, a detail may belong to a neighbouring one.
- **Nobody has published how Arkham or 007 First Light picks an animation.** What is known about the selection logic comes from watching the games, from fan guides and from rebuilds. Those parts are marked.
- Labels: **[dev]** a developer or the studio said it, **[press]** a review or article, **[community]** a guide, forum or fan rebuild, **[ours]** our own inference.

"The latest Mission Impossible game" is taken to be **007 First Light** (IO Interactive, 2026). No recent Mission: Impossible game with this kind of combat turned up, and 007 matches the description, down to the shared pedigree.

## The short version

1. **Arkham's variety is mostly authored volume plus a simple input.** One strike button, a large set of animations, and code that picks one that fits.
2. **007 First Light adds the surroundings.** Its base is deliberately Arkham's. Walls, desks, rails and ledges then change what a grab or takedown becomes.
3. **There are two families: paired and hit-tested.** In a paired system, attacker and victim play a matched animation, which looks best and can cover any distance. In a hit-tested system the weapon hits whatever it meets. Assassin's Creed moved from the first to the second. Montante is already firmly in the second.
4. **A long reach is the usual price of paired systems.** Complaints about Arkham's descendants are about snapping, whiffing at air and lost control over the target.
5. **The historical montante manual is itself a context table.** Its rules are set sequences named by situation: people in front and behind, a street to block, opponents with shields.

## 1. Batman: Arkham (Rocksteady, 2009–2015)

### How it was conceived

- The shipped combat was the third system the team built. The first was a full rhythm game, and that idea survived in FreeFlow's timing. **[dev]** ([Game Developer](https://www.gamedeveloper.com/business/rocksteady-s-sefton-hill-unmasks-i-batman-arkham-asylum-i-), [Power Up Gaming](https://powerupgaming.co.uk/2016/12/23/rocksteady-explains-batman-arkham-asylums-rhythm-game-origins-praises-complete-freedom-given-by-dc/))
- Director Sefton Hill named the films of Jackie Chan, Yuen Biao and Sammo Hung as the model for its cadence. **[dev]** (Power Up Gaming, above)
- Guiding rule: what is simple for Batman should be easy for the player. **[dev]** (Game Developer, above)

### Context that changes the attack

| Context | What changes | Source |
| --- | --- | --- |
| Stick direction and nearest enemy that way | Who is attacked. With no direction, whoever is in front | [community] [StrategyWiki](https://strategywiki.org/wiki/Batman:_Arkham_Asylum/Combat), [Prima](https://primagames.com/eguides/batman-arkham-knight-eguide/game-play/combat-scenarios) |
| Combo length | From the third blow Batman enters FreeFlow, moves differently and reaches farther | [community] [MajorSlack](https://majorslack.com/batman-arkham-origins-walkthrough/batman-arkham-origins-combos-freeflow-takedowns/), Prima |
| Time since the last hit | The combo ends after about a second | [community] MajorSlack, [Neoseeker FAQ](https://www.neoseeker.com/batman-arkham-asylum/faqs/242961-batman-aa-combat.html) |
| Number of attackers at once | From Arkham City, one counter can answer two or three enemies with a shared animation | [dev] [PlayStation Blog](https://blog.playstation.com/archive/2011/10/14/arkham-city-qa-rocksteady-answers-your-questions/) |
| Enemy next to a usable object (Knight) | The enemy is highlighted, and a takedown uses the object | [community] [VideoGamer](https://www.videogamer.com/guides/batman-arkham-knight-guide-how-to-master-the-combat-system) |
| Last enemy down (Knight) | Batman holds a stance over them before standing up | [dev] [Dualshockers](https://www.dualshockers.com/batman-arkham-knight-will-feature-new-animations-for-batman-villains-and-essentially-every-npc/) |

### How much animation it took

An animator told a journalist at Eurogamer Expo 2011 how the sequel's combat had grown:

> doubled the number of animations in the combat

— *The Average Gamer*, reporting Rocksteady animator Adam Vincent, [2011 interview](http://www.theaveragegamer.com/2011/09/28/in-batman-arkham-city-every-single-place-is-unique/)

The later art book says "nearly doubled" and credits the figure to lead animator Zafer Coban ([scan](https://www.scribd.com/document/932619416/The-Art-of-Rocksteady-s-Batman-Arkham-Asylum-Arkham-City-Game-Art)). *Relevance:* Rocksteady's route to variety was to add content behind the same button. No absolute count was found.

### How it probably selects

A poster on the Unity forum describes the likely logic: find the next target, choose the best fit, then line the two bodies up.

> Presets animations for both player and enemies. Code that factors distance/rotation/state to play the right animation with some randomization.

— forum poster, [Unity Discussions](https://discussions.unity.com/t/how-does-the-batman-arkham-games-combat-system-work/509429) **[community]**, an outsider's guess

*Relevance:* it is the most common reading of the system and a fair starting model. As pseudocode **[ours]**:

```ts
target  = nearest(enemies, { inDirectionOf: stick ?? facing })
fits    = strikes.filter(s => s.fits({ distance, angle, targetState, combo }))
strike  = pickRandom(fits.without(lastStrike))
playTogether(batman, target, strike)   // matched pair, slid into place
```

### Criticism

- FreeFlow sometimes misses its intended target and Batman punches the air. Players also report too little say over who is attacked. **[community]** ([GameFAQs](https://gamefaqs.gamespot.com/boards/768083-batman-arkham-knight/79078384), [Steam](https://steamcommunity.com/app/209000/discussions/0/3034851680618917727))
- Imitators copied the structure but not the deeper late-game options. **[community]** ([ResetEra](https://www.resetera.com/threads/i-miss-batman-arkham-free-flow-combat.1575481/))

### Arkham Shadow (VR, 2024)

Camouflaj had to rebuild FreeFlow around a player's real punches. Its GDC 2026 talk contrasts that with the originals:

> Traditional games "milk" each input duration and control rhythm via canned animations

— Ryan Darcey, [GDC 2026 slides](https://media.gdcvault.com/gdc2026/Slides/Darcey_Ryan_Punching+Across+the+Room+in+Batman_+Arkham+Shadow.pdf) **[dev]**

*Relevance:* it names a hidden job of varied animations. Their length sets the rhythm. A new attack of a different length changes the balance, not just the look. The deck also says the movement should start as soon as possible, and that fast travel feels fine when tied to the player's gesture.

## 2. 007 First Light (IO Interactive, 2026)

### Lineage

Senior combat designer Tom Marcham on the starting point:

> The very base of our combat is similar to the Arkham combat system. That is deliberate.

— to TheGamer, as reported by [PlayFront](https://playfront.de/en/007-first-light-io-interactive-enthuellt-die-geheime-formel-hinter-dem-kampfsystem/) ([original interview](https://www.thegamer.com/007-first-light-io-interactive-combat-system-interview-tom-marcham/)) **[dev]**

*Relevance:* familiar inputs come first, so that Bond is competent from the first fight. The novelty sits on top.

- The pedigree is literal. Adam Vincent, the Arkham animator quoted above, led combat design on 007. Outlets differ on his exact title. **[press]** ([GameSpot](https://www.gamespot.com/articles/sleeping-dogs-may-never-get-the-sequel-it-deserves-but-heres-the-next-best-thing/))
- Other named influences: Uncharted for destructible surroundings ([TechRadar](https://www.techradar.com/gaming/007-first-light-gameplay-director-says-players-will-see-the-arkham-games-in-the-combat-as-well-as-uncharted-in-its-destructive-environments)), Sleeping Dogs for environmental takedowns and rushing a grabbed enemy, plus Sifu and the Daniel Craig films ([GameSpot](https://www.gamespot.com/articles/hack-and-bash-how-007-first-light-mixes-high-tech-gadgets-with-old-school-brawling/)). **[dev]**

### Context that changes the attack

| Context | What changes | Source |
| --- | --- | --- |
| Enemy beside a wall | Grab, then slam the head into it | [press] [Shacknews](https://www.shacknews.com/article/149293/007-first-light-review-score) |
| Desk edge or low wall | A takedown over that edge | [press] [Jump Dash Roll](https://www.jumpdashroll.com/article/007-first-light-review) |
| Rail or ledge | Head into the rail, or over the side | [press] [Dying Art Media](https://www.dyingartmedia.com/gaming/review-007-first-light/) |
| Breakable machinery or hazard | Enemy thrown into it | [press] [Steam Deck HQ](https://steamdeckhq.com/game-reviews/steam-deck/007-first-light/) |
| Enemy staggered enough | A takedown ends the fight early | [community] [GMTreks](https://gmtreks.com/007-first-light/page/01KT5V8BW0DMFTS88V8TFH3T1C) |
| Loose object to hand | It is thrown | [dev] [TechRadar via Yahoo](https://tech.yahoo.com/gaming/articles/007-first-light-combat-designer-151151102.html) |

### Tone

> I think you will feel a little scrappy. I think it will feel a little grungy and dirty, and you'll get smacked a lot.

— Tom Marcham, [TechRadar via Yahoo](https://tech.yahoo.com/gaming/articles/hell-kill-needs-hes-not-163000680.html) **[dev]**

*Relevance:* the shared skeleton gets its identity from character. Batman is precise and Bond improvises. Marcham also stresses the work spent on how Bond is hit and recovers, so reactions carry part of the variety.

### Reception

Reviews praise the impact and the animations. The complaints are a shallow set of attacks ([Analog Stick Gaming](https://www.analogstickgaming.com/game-reviews/007-first-light)), clunky and overly familiar fights (Steam Deck HQ, above), and groups that never flow as well as they could ([But Why Tho](https://butwhytho.net/2026/05/007-first-light-review-james-bond-ioi/)). **[press]** Environmental takedowns alone do not make fighting a crowd fluid, and crowds are most of Montante.

## 3. Other games worth borrowing from

### Assassin's Creed: from paired to hit-tested

Origins' director on what the older games did, and what replaced it. In a paired system, pressing attack brought the two fighters together whatever the distance. In the new one a swing hits what is in its path or misses.

> We've gone to a hitbox system

— Ashraf Ismail, [ComicBook.com](https://comicbook.com/gaming/news/assassins-creed-origins-new-combat-details/) **[dev]**

*Relevance:* this is the central choice for us. Montante cuts along the real path of the blade, so a borrowed Arkham-style pair would be a step back. The variety has to come from the attacker's motion, chosen so the blade truly passes through the right enemies. A forum post says the change made the animators' work harder ([ResetEra](https://www.resetera.com/threads/assassins-creed-odyssey-animation-hitbox-and-load-in-problems.73767/), unverified).

### Sifu (Sloclap, 2022): a move for each situation

The hero has about 160 moves by one account, more than 200 movements and animations by another. The animation director said each was designed for a specific context. **[dev]** ([GamesRadar](https://www.gamesradar.com/sifu-developers-talk-about-its-160-moves-each-was-designed-for-a-particular-situation/), [Unreal Engine](https://www.unrealengine.com/en-US/developer-interviews/old-boy-john-wick-sifu-the-design-of-a-pak-mei-master)) Motion capture could not be used raw, and was keyframed to keep attacks playable ([Digital Trends](https://digitaltrends.com/gaming/sloclap-sifu-animation-interview)).

*Relevance:* write down the situation first, then make the move. A move without a situation is only noise.

### Sleeping Dogs (United Front, 2012): the surroundings as finishers

It offers several dozen environmental finishers, reached by dragging a grabbed enemy to an object. **[dev]** ([GameSpot postmortem](https://www.gamespot.com/articles/postmortem-making-kung-fu-right-in-sleeping-dogs/1100-6391774/), [God is a Geek](https://www.godisageek.com/2012/07/interview-sleeping-dogs-dan-sochan-producer-united-front-games)) It does not snap between enemies as Arkham does ([PC Gamer](https://www.pcgamer.com/uk/sleeping-dogs-preview-2)).

### Mad Max (Avalanche, 2015): enemy state plus place

Attacks vary with the surroundings and the enemy's state. A dazed enemy near a wall has their head driven into it. A Fury meter adds heavier finishers. **[press]** ([Cultured Vultures](https://culturedvultures.com/best-of-the-ps-bunch-april-2018-mad-max/), [Game Informer](https://gameinformer.com/games/mad_max/b/playstation4/archive/2015/08/31/desert-sessions-in-repetition))

*Relevance:* two conditions together (dazed **and** near a wall) make a move feel earned. One condition alone fires too often.

### Shadow of Mordor (Monolith, 2014): Arkham with a sword

The closest match in weapon. Reviewers note how the hero passes from one enemy to the next with few breaks ([Gamers Nexus](https://gamersnexus.net/games/1655-shadow-mordor-isnt-lotr-game-review)). Longer chains unlock special moves. **[press]** The postmortem warns:

> seemingly trivial changes to animation or timing can have enormous implications on gameplay and balance

— Monolith, [Game Developer postmortem](https://www.gamedeveloper.com/audio/postmortem-monolith-productions-i-middle-earth-shadow-of-mordor-i-) **[dev]**

*Relevance:* the same warning as Arkham Shadow's. Variants of one attack should share its timing unless a difference is wanted.

### God of War (Santa Monica, 2018)

Kratos sends enemies where the camera faces, and the distance at which attacks pull him in was changed for the hardest difficulty so that position mattered more. **[dev]** ([PlayStation Blog](https://blog.playstation.com/2018/05/16/16-tips-to-conquer-the-give-me-god-of-war-difficulty-mode/), [GDC 2019 slides](https://media.gdcvault.com/gdc2019/presentations/Sheth_Mihir_EvolvingCombat.pdf)) The second point comes from a third party's summary of the talk.

*Relevance:* pull-in distance is a tuning value. A small one adds polish, a large one removes footwork.

### Marvel's Spider-Man (Insomniac, 2018)

A likely source of good material that we could not open. Start with [The Animation of 'Marvel's Spider-Man'](https://gdcvault.com/play/1025971/The-Animation-of-Marvel-s) (GDC 2019).

## 4. Techniques

### Choosing by rules, most specific first

Valve's dialogue system for Left 4 Dead matches hundreds of facts about the world against thousands of possible lines. The most specific matching rule wins, and general ones are the fallback. It also remembers what was said. **[dev]** ([GDC 2012](https://gdcvault.com/play/1015528/AI-driven-Dynamic-Dialog-through), [Emily Short's notes](https://emshort.blog/2012/03/16/gdc-2012-talk-on-dynamic-dialogue/))

*Relevance:* it is about speech, but the problem is ours. The default strokes are the rules with no conditions. Each new attack adds a rule and changes no other. **[ours]**

```ts
facts = { angle, distance, speed, chain, lastStroke, bladeSide, enemiesAhead, enemiesBehind, nearTree, targetState }
rules = [
  { stroke: "falling", when: {} },                                   // today's default
  { stroke: "sweepBoth", when: { enemiesAhead: ">0", enemiesBehind: ">0" } },
]
stroke = mostConditionsMet(rules, facts, { avoid: lastStroke })
```

### Never the same one twice

Game Creator's reaction system does this in two steps: the first entry whose conditions hold, then a random clip from its list without repeating. ([docs](https://docs.gamecreator.io/melee/reactions/))

### Reaching the target

Unreal's motion warping marks a window in the attack during which the root is stretched towards a target. ([Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-warping-in-unreal-engine)) Limits on how far have to be added by the game.

### Leaving one animation partway through another

- **Inertialization** (Gears of War 4). Rather than blend two animations, switch at once and let the leftover difference and speed die away. Bollo's talk puts it at 60% cheaper than blending. **[dev]** ([GDC 2018](https://gdcvault.com/play/1025165/Inertialization-High-Performance-Animation-Transitions), [SIGGRAPH 2017](https://history.siggraph.org/wp-content/uploads/2022/09/2017-Talks-Bollo_High-Performance-Animation-in-Gears-of-War-4.pdf))
- **Motion matching** (For Honor). Choose the next frames by how well they fit the current pose and the intended path. **[dev]** ([GDC 2016](https://www.gdcvault.com/play/1022985/Motion-Matching-and-The-Road)) It needs a large motion library, which we do not have. The idea of scoring a candidate by its distance from the current pose carries over.
- **Partial and complete cancels.** An attack can be left either at set windows or at any moment. ([Game Developer](https://www.gamedeveloper.com/game-platforms/combat-canceled-i-god-of-war-i-action-game-design))

### Variety from few poses

David Rosen's *An Indie Approach to Procedural Animation* (Overgrowth) gets fluid movement out of very few key poses with curves and physics. **[dev]** ([GDC 2014](https://gdcvault.com/play/1020049/Animation-Bootcamp-An-Indie-Approach)) Our strokes are already made this way.

### Rebuilds to study

- [mixandjam/Batman-Arkham-Combat](https://github.com/mixandjam/Batman-Arkham-Combat): directional attacks and counters in Unity, with [a written overview](https://deepwiki.com/mixandjam/Batman-Arkham-Combat). Code not read.
- [Freeflow Arena](https://discover.therookies.co/2025/10/28/building-a-cinematic-combat-system-in-unreal-engine-5) by Jonny Renaut: one person, 40 to 60 hand-keyed animations, with a [development report](https://gradex.staffs.ac.uk/wp-content/uploads/2025/05/5244_Jonny-Renaut-Development-Report.pdf) that lists targeting bugs. A useful measure of scale for a small team.

## 5. The historical montante

Diogo Gomes de Figueyredo's *Memorial da Prattica do Montante* (1651) teaches the weapon as sixteen simple and sixteen compound rules, each a fixed sequence of steps and cuts practised alone. ([Oakeshott Institute translation](https://oakeshott.org/wp-content/uploads/2016/10/Figueiredo_Montante_Translation_Myers_and_Hick_v2.pdf), [Wiktenauer](https://wiktenauer.com/wiki/Diogo_Gomes_de_Figueyredo), [AGEA overview](https://ageaeditora.com/en/an-overview-of-the-iberian-montante/))

Situations the excerpts name:

- people in front and behind
- opponents with shields
- holding a street by blocking it from side to side
- driving opponents before you
- separating people who are fighting
- from a 1563 text: leaving a narrow street unhurt, and sweeping a square

*Relevance:* this gives new attacks a source that belongs to this game and to no other. Arkham supplies the method of choosing, and the manual supplies the moves. The rules' exact steps still have to be read in the translation.

## 6. What Montante already does

Read from the code on this branch.

| Context | Used today? | Where |
| --- | --- | --- |
| Angle of the aim from the facing | Yes: falling under 35°, rising to 125°, spinning beyond | `directionalAttack` in `src/wheelingStroke.ts` |
| Side the blade is on | Yes: mirrors the pose, not the kind of attack | same |
| Speed and direction of the run | Yes: timing, damage, carry and brace | `swingTiming` in `src/motion.ts` |
| Pressing again mid-swing | Yes: queues the next stroke, or steers a direct one | `linkWheel` in `src/wheelingStroke.ts` |
| Leaping forward or back | Yes: slam and back slam | `strike` in `src/rules/moves.ts` |
| Height of the target | Yes: the cut dips for a low one | `aimWheelHeight` in `src/wheelingStroke.ts` |
| How long the chain is, which strokes came before | No | |
| How many enemies, and where they stand around you | No | |
| Distance to the target | Only to find one when no direction is given | `nearestTarget` in `src/rules/moves.ts` |
| Whether the target is reeling or attacking, and its size | Not in the choice of stroke | |
| Trees and other terrain | Not in the choice of stroke | |

Two things make growth easier than in most games. Strokes are curves of blade angles and palm positions, not recorded clips. And every stroke begins and ends at one of two shared guards with the same tangent, so any stroke can follow any other.

Limits to keep in mind:

- **Same inputs, same game.** The choice runs in the rules. Any randomness must use `roll(entity)`, and any memory needs a column. See [data-layout.md](data-layout.md).
- **The aim belongs to the player.** The game reads a deliberate direction, so the choice should change how he strikes, never whom.
- **The blade really cuts.** A new path changes who is hit, how hard and how bodies come apart.

## 7. Questions for the brainstorm

1. **Looks or rules?** Should a contextual attack only look different, or also reach, hit or push differently? Every source above warns that timing is balance.
2. **Which contexts first?** The strongest candidates, since nothing uses them yet: enemies on both sides, position in the chain, a reeling target, and a gap to close.
3. **How much pull-in?** None, a short step, or a lunge? This decides how much it feels like Arkham.
4. **Finishers?** Something for the last enemy of a wave, given that deaths already follow the real cut?
5. **Predictable or surprising?** The most specific rule always wins, or some chance among equals?

## Still to read

These are the blocked sources most likely to change the picture: TheGamer's Marcham interview, the Arkham Shadow and God of War slides, the Spider-Man animation talk, Renaut's report and the Figueyredo translation.
