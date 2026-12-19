import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { locationSchema, speciesSchema, stateSchema, temporarySchema } from './lib/schema';

const species = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/species' }),
  schema: speciesSchema,
});

const locations = defineCollection({
  loader: glob({ pattern: '**/*.yaml', base: './src/data/locations' }),
  schema: locationSchema,
});

const states = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/states' }),
  schema: stateSchema,
});

const temporary = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/temporary' }),
  schema: temporarySchema,
});

export const collections = { species, locations, states, temporary };
