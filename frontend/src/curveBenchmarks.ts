export type BenchmarkDimension='department'|'function'|'depth'|'team'|'location'|'gender'|'age_band'|'tenure'|'position_level'|'employment_category'|'employment_status';
export type BenchmarkGroup={label:string;counts:number[];rated_count:number};
export type Benchmarks={review_year:string|null;dimension:BenchmarkDimension;minimum_rated:number;groups:BenchmarkGroup[]};
export function benchmarkDistribution(group:BenchmarkGroup,percentage:boolean):number[]{return percentage?group.counts.map(n=>Math.round(n*1000/group.rated_count)/10):group.counts;}

export const BENCHMARK_DIMENSIONS:{value:BenchmarkDimension;label:string}[]=[{value:'department',label:'Department'},{value:'function',label:'Function'},{value:'depth',label:'Levels below CEO'},{value:'team',label:'Team'},{value:'location',label:'Location'},{value:'gender',label:'Gender'},{value:'age_band',label:'Age band'},{value:'tenure',label:'Tenure band'},{value:'position_level',label:'Position level'},{value:'employment_category',label:'Employment category'},{value:'employment_status',label:'Employment status'}];
