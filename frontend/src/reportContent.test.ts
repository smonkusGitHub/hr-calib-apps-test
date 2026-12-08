import {expect,it} from "vitest";
import {reportEvidence} from "./reportContent";
import {withEvidence} from "./testing/employee";
import {buildRows,renderHTML,createPdfDocument} from "./briefingReport";
it('includes only explicitly selected PDP sections',()=>{
 const employee=withEvidence('A');employee.overall_summary_comments='Overall leader';employee.self_overall='Overall self';
 expect(reportEvidence(employee,[])).toBe('');
 expect(reportEvidence(employee,['overall'])).toContain('Overall leader');
 expect(reportEvidence(employee,['overall'])).not.toContain('Complete evidence');
 expect(reportEvidence(employee,['performance'])).toContain('Complete evidence for A');
 expect(reportEvidence(employee,['development'])).not.toContain('Complete evidence');
 const rows=buildRows([{id:'A',name:'A',title:'Role',department:'Team',manager:'Manager',level:'B',ly:4,orig:5,ty:3,overview:'PRIVATE GOAL DETAILS',rationale:'Calibration explanation'}]);
 const html=renderHTML({includeOverview:false},rows);
 expect(html).not.toContain('PRIVATE GOAL DETAILS');expect(html).toContain('Calibration explanation');
 const pdf=createPdfDocument({includeOverview:false},rows);
 expect(pdf.doc.output()).not.toContain('PRIVATE GOAL DETAILS');
});
