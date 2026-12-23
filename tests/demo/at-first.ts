/** The words of a page, without its tags. */
export const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
/** What a person sees before opening anything: closed details keep only their summary. */
export function atFirst(html: string): string {
    let out = '', hidden = 0; const shut: boolean[] = [];
    for (const token of html.split(/(<[^>]+>)/)) {
        if (/^<details/.test(token)) { shut.push(!/\sopen(=|>|\s)/.test(token)); if (shut.at(-1)) hidden++; }
        else if (token === '</details>') { if (shut.pop()) hidden--; }
        else if (/^<summary/.test(token)) { if (shut.at(-1)) hidden--; }
        else if (token === '</summary>') { if (shut.at(-1)) hidden++; }
        out += hidden && !token.startsWith('<') ? '' : token;
    }
    return words(out);
}
