# Neural-Network Training

GDNN uses neuroevolution: it evaluates complete neural networks in the game, keeps the networks that perform best, and produces a new generation from them. It does not choose random actions during a run and it does not need a prerecorded human playthrough.

## Network

Each agent has a fully connected `32 -> 24 -> 2` network:

- Ten player and course values: height, vertical velocity, grounded state, gravity, speed, progress, size, dual state, previous action, and floor or ceiling clearance.
- Eight one-hot values for cube, ship, ball, UFO, wave, robot, spider, and swing.
- Four values for each of the next three relevant objects: horizontal distance, vertical distance, size, and gameplay kind.
- One gap sensor and one dual-body separation value.
- Two sigmoid outputs: press/tap and hold.

The same inputs and weights always produce the same outputs. Randomness is limited to initial weights, crossover choices, mutation, and the small number of new networks introduced between generations.

## Evolution

Fitness primarily rewards horizontal progress. Smaller rewards are added for survival time and passing gameplay objects, while excessive action changes and collisions receive small penalties.

At the end of a generation GDNN:

1. Ranks agents by fitness and preserves the top 6 percent unchanged.
2. Selects parents from the strongest quarter with four-way tournaments.
3. Crosses parent weights to create children.
4. Mutates children, increasing mutation rate and strength when progress stagnates.
5. Adds about 5 percent new random networks to preserve genetic diversity.

Generation logs include best and average fitness. An increasing average means useful behavior is spreading through the population, not merely appearing in one lucky agent.

## Persistence

The best network is stored in browser local storage under a versioned key for its course. Endless mode has one key, and every imported level ID has its own key. On the next run, the champion is copied unchanged and roughly 70 percent of the initial population is made from mutated versions of it.

Clearing site data clears saved champions. JSONL movement logs do not currently restore a champion automatically; they are replay and audit files.

## Training Settings

- **Duration** accepts seconds and mixed units, such as `30s`, `2m 30s`, or `0h 2m 30s`.
- **Population** controls how many networks compete per generation. Larger populations explore more behavior but cost more CPU time.
- **Simulation speed** controls 1 to 60 physics steps per displayed browser frame.
- **Log FPS** controls trajectory sampling from 5 to 60 samples per simulated second.

Longer training and a larger population usually improve difficult levels, but neuroevolution cannot guarantee a perfect solution for every imported layout, especially where unsupported moving triggers are essential.
