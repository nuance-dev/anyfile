# ---
# jupyter:
#   jupytext:
#     text_representation:
#       extension: .py
#       format_name: percent
#   kernelspec:
#     display_name: Python 3
#     name: python3
# ---

# %% [markdown]
# # A drunkard's walk
#
# After $n$ steps of length one in random directions, how far away is the walker?
# On average the distance grows like $\sqrt{n}$, not like $n$.

# %%
import numpy as np

rng = np.random.default_rng(7)

def walk(n):
    angle = rng.uniform(0, 2 * np.pi, n)
    return np.cumsum(np.column_stack([np.cos(angle), np.sin(angle)]), axis=0)

# %% [markdown]
# ## A thousand walkers

# %%
far = np.array([np.hypot(*walk(400)[-1]) for _ in range(1000)])
print(far.mean(), np.sqrt(np.pi * 400) / 2)
