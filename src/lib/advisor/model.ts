/** The Claude model used for the advisor and document extraction. Kept in its own module so the
 * worker can import it without pulling in the advisor engine (and its Next.js dependencies). */
export const ADVISOR_MODEL = "claude-opus-5-5";
