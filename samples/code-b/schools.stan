// Eight schools: how much did coaching help in each?
data {
  int<lower=0> J;               // number of schools
  array[J] real y;              // measured effect
  array[J] real<lower=0> sigma; // its standard error
}

parameters {
  real mu;
  real<lower=0> tau;
  vector[J] eta;
}

transformed parameters {
  vector[J] theta = mu + tau * eta;
}

model {
  mu ~ normal(0, 5);
  tau ~ cauchy(0, 5);
  eta ~ std_normal();
  y ~ normal(theta, sigma);
}

generated quantities {
  array[J] real y_rep = normal_rng(theta, sigma);
  int best = sort_indices_desc(theta)[1];
}
