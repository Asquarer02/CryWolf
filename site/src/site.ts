export const repoUrl = "https://github.com/Asquarer02/CryWolf";

/** The address of one of this site's pages or files, below the site's base. */
export function link(path = ""): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, "")}/${path}`;
}
