import { z } from 'zod';
import { characters, hardLimits } from '../shared/contracts.mjs';

const cap = (max: number, fallback: number) =>
  z.coerce.number().int().min(1).max(max).default(fallback);

/** How many characters a learning's title and description may have on this service. */
export const learningLimitsSchema = z
  .object({
    LEARNING_TITLE_MAX_CHARACTERS: cap(hardLimits.title, 100),
    LEARNING_DESCRIPTION_MAX_CHARACTERS: cap(hardLimits.description, 500),
  })
  .transform((env) => ({
    title: env.LEARNING_TITLE_MAX_CHARACTERS,
    description: env.LEARNING_DESCRIPTION_MAX_CHARACTERS,
  }));

export type LearningLimits = z.output<typeof learningLimitsSchema>;

export const defaultLearningLimits: LearningLimits = learningLimitsSchema.parse({});

/** Rejects a title or description over this service's caps, the same way as a schema failure. */
export function checkLimits(
  input: { title: string; description: string },
  limits: LearningLimits,
): void {
  const within = (field: keyof LearningLimits) =>
    z
      .string()
      .refine(
        (value) => characters(value) <= limits[field],
        `Use at most ${limits[field]} characters`,
      );
  z.object({ title: within('title'), description: within('description') }).parse(input);
}
