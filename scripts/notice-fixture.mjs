// Synthetic mission, bulletin and time using a Cape Canaveral notice format.
const body='SPACE LAUNCH OPERATIONS FOR STARSHIP FLIGHT 17: A. FROM 28-37-03N/080-36-08W TO 28-56-00N/080-12-00W TO 28-52-00N/080-07-00W TO 28-34-00N/080-21-00W TO 28-28-29N/080-32-03W TO BEGINNING B. FROM 24-12-11N/074-11-05W 17/1700 MAR 30 TO 17/1900 MAR 30. 18/1700Z MAR 30 TO 18/1900Z MAR 30. CANCEL AT//182000Z MAR 30//';
export const notice='<item><title>SAFETY/SPACE OPERATIONS/CGD-SE BNM 9011-30</title><description><![CDATA[<p>'+body.replaceAll(' TO ','<br />TO&nbsp;').replace('STARSHIP ','STARSHIP<br />')+'</p>]]></description></item>';
export const time=1900000000000;
export const xml=s=>'<rss><channel>'+s+'</channel></rss>';
