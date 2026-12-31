# Films with a high rating and who played in them
with
  recent := (select Movie filter .year >= 2015),
  mean := math::mean(recent.reviews.rating),

select recent {
  title,
  year,
  rating := math::mean(.reviews.rating),
  above := math::mean(.reviews.rating) - mean,
  actors: {
    name,
    @character_name,
  } order by @billing limit 5,
}
filter count(.reviews) > 10
order by .rating desc empty last
limit 20;

insert Movie {
  title := 'The Long Tide',
  year := 2024,
  actors := (select Person filter .name in {'First Actor', 'Second Actor'}),
};
