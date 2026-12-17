/** A trimmed TMDB `/movie/603` response with every appended section the client reads. */
export const MATRIX = {
  id: 603,
  title: 'The Matrix',
  original_title: 'The Matrix',
  overview: 'A hacker learns the truth.',
  release_date: '1999-03-31',
  poster_path: '/matrix.jpg',
  backdrop_path: '/matrix-bg.jpg',
  vote_average: 8.217,
  vote_count: 25_000,
  popularity: 80.5,
  runtime: 136,
  tagline: 'Welcome to the Real World.',
  genres: [{ name: 'Action' }, { name: 'Science Fiction' }],
  spoken_languages: [{ iso_639_1: 'en' }],
  external_ids: { imdb_id: 'tt0133093' },
  videos: {
    results: [
      { key: 'teaser1', site: 'YouTube', type: 'Teaser' },
      { key: 'vKQi3bBA1y8', site: 'YouTube', type: 'Trailer', official: true },
    ],
  },
  credits: {
    cast: [
      { name: 'Laurence Fishburne', character: 'Morpheus', order: 1, profile_path: '/lf.jpg' },
      { name: 'Keanu Reeves', character: 'Neo', order: 0, profile_path: '/kr.jpg' },
    ],
    crew: [
      { name: 'Lana Wachowski', job: 'Director' },
      { name: 'Someone', job: 'Editor' },
    ],
  },
  'watch/providers': {
    results: {
      IN: {
        link: 'https://www.themoviedb.org/movie/603/watch?locale=IN',
        flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/nf.jpg' }],
        rent: [{ provider_id: 2, provider_name: 'Apple TV', logo_path: '/a.jpg' }],
      },
      bad: { flatrate: [] },
    },
  },
  release_dates: {
    results: [{ iso_3166_1: 'US', release_dates: [{ certification: '' }, { certification: 'R' }] }],
  },
};
