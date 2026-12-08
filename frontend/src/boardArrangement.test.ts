import {expect,it} from "vitest";
import {arrangeEmployees} from "./boardArrangement";
import {employee} from "./testing/employee";
it('arranges cards without mutating the population and keeps unknown movements last',()=>{
 const rows=[employee('Z',{employee_name:'Zoe',position_level:'L10',rating_overall_last_year:1,rating_overall_current:3,rating_overall_calibrated:3}),employee('A',{employee_name:'Amy',position_level:'L2',rating_overall_last_year:5,rating_overall_current:5,rating_overall_calibrated:3}),employee('B',{employee_name:'Ben',position_level:'',rating_overall_last_year:null,rating_overall_current:3,rating_overall_calibrated:3})];
 const ids=(sort:Parameters<typeof arrangeEmployees>[1])=>arrangeEmployees(rows,sort).map(e=>e.employee_id);
 expect(ids('name')).toEqual(['A','B','Z']);expect(ids('name-desc')).toEqual(['Z','B','A']);
 expect(ids('level')).toEqual(['A','Z','B']);expect(ids('level-desc')).toEqual(['Z','A','B']);
 expect(ids('calibrated')).toEqual(['A','B','Z']);expect(ids('increase')).toEqual(['Z','A','B']);expect(ids('decrease')).toEqual(['A','Z','B']);
 expect(ids('recent')).toEqual(['Z','A','B']);expect(rows.map(e=>e.employee_id)).toEqual(['Z','A','B']);
});
