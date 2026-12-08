import {expect,it} from "vitest";
import {THEME_PRESETS,matchingThemePreset} from "./themePresets";
import {DEFAULT_THEME,themeContrastIssues,validTheme} from "./theme";
it('supplies five complete readable presets and detects custom colours',()=>{
 expect(THEME_PRESETS.map(p=>p.label)).toEqual(['CPA','Light','Professional','Bright','Neutral']);
 for(const preset of THEME_PRESETS){expect(validTheme(preset.colors)).toBe(true);expect(themeContrastIssues(preset.colors)).toEqual([]);expect(matchingThemePreset(preset.colors)?.id).toBe(preset.id)}
 expect(matchingThemePreset({...DEFAULT_THEME,changeBackground:'#F0F0F0'})).toBeUndefined();
});
