// When the New York Stock Exchange is shut or closes early. Computed, so nothing expires at the end of a year.
const DAY=86400000,at=(y,m,d)=>Date.UTC(y,m-1,d),weekday=t=>new Date(t).getUTCDay()
const nth=(y,m,day,n)=>at(y,m,1+(day-weekday(at(y,m,1))+7)%7+7*(n-1)) // n-th weekday of a month
function easter(y){
 const a=y%19,b=Math.floor(y/100),c=y%100,d=b>>2,e=b%4,g=Math.floor((8*b+13)/25),h=(19*a+b-d-g+15)%30,i=c>>2,k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114
 return at(y,Math.floor(n/31),n%31+1)
}
// Saturday holidays move to Friday, Sunday ones to Monday. New Year's Day never moves back into December.
const observed=t=>weekday(t)===6?t-DAY:weekday(t)===0?t+DAY:t
const cache=new Map()
function year(y){
 if(cache.has(y))return cache.get(y)
 const newYear=at(y,1,1),mayEnd=at(y,5,31),thanks=nth(y,11,4,4)
 const shut=new Set([...(weekday(newYear)===6?[]:[observed(newYear)]),nth(y,1,1,3),nth(y,2,1,3),easter(y)-2*DAY,mayEnd-(weekday(mayEnd)+6)%7*DAY,observed(at(y,6,19)),observed(at(y,7,4)),nth(y,9,1,1),thanks,observed(at(y,12,25))])
 const early=new Set([at(y,7,3),thanks+DAY,at(y,12,24)].filter(t=>!shut.has(t)))
 cache.set(y,{shut,early})
 return cache.get(y)
}
// Minute of the New York day when regular trading ends: 960 is 16:00, 780 is 13:00, 0 means no trading.
export function closingMinute(y,m,d){
 const t=at(y,m,d),{shut,early}=year(y)
 return weekday(t)%6===0||shut.has(t)?0:early.has(t)?780:960
}
