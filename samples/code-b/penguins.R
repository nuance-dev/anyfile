# Flipper length against body mass, one line for each species
library(dplyr)
library(ggplot2)
library(palmerpenguins)

penguins |>
  filter(!is.na(sex)) |>
  group_by(species) |>
  summarise(n = n(), mass = mean(body_mass_g), sd = sd(body_mass_g)) |>
  arrange(desc(mass)) |>
  print()

fit <- lm(body_mass_g ~ flipper_length_mm * species, data = penguins)
cat("R squared:", round(summary(fit)$r.squared, 3), "\n")

p <- ggplot(penguins, aes(flipper_length_mm, body_mass_g, colour = species)) +
  geom_point(alpha = 0.6, size = 2) +
  geom_smooth(method = "lm", se = FALSE) +
  scale_colour_brewer(palette = "Dark2") +
  labs(x = "Flipper length (mm)", y = "Body mass (g)", colour = NULL) +
  theme_minimal(base_size = 14)

ggsave("penguins.png", p, width = 7, height = 5, dpi = 200)
