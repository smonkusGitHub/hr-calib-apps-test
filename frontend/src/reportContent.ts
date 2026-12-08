import type {Employee} from "./types";
import {goalEvidenceText} from "./extractFields";
import {commentText} from "./richText";
import {planGoalGroup} from "./components/PdpPlan";
export const REPORT_SECTIONS=[['overall','Overall comments'],['performance','Performance goals'],['values','Values goals'],['team','Team / leadership goals'],['development','Development goals'],['midyear','Mid-year assessment'],['other','Other evidence']] as const;
export type ReportSection=typeof REPORT_SECTIONS[number][0];
export function reportEvidence(employee:Employee,sections:ReportSection[]):string{
 const parts:string[]=[];
 if(sections.includes('overall'))parts.push(`OVERALL COMMENTS
Leader: ${commentText(employee.overall_summary_comments)||'Not supplied'}
Employee: ${commentText(employee.self_overall)||'Not supplied'}`);
 const goals=employee.goals ?? employee.objectives.map(g=>({...g,section:g.section||'My Performance Goals'}));
 for(const [key,label] of REPORT_SECTIONS){if(key==='overall'||!sections.includes(key))continue;const selected=goals.filter(g=>planGoalGroup(g.section)===key);parts.push(`${label.toUpperCase()}
${selected.length?selected.map(goalEvidenceText).join('\n\n'):'Not supplied in this extract.'}`)}
 return parts.join('\n\n');
}
