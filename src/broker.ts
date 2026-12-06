import amqp from 'amqplib';
import { service } from './db.js';
export async function broker(){
 const connection=await amqp.connect(process.env.BROKER_URL ?? 'amqp://pariksha:local@localhost');
 const channel=await connection.createConfirmChannel();
 await channel.assertExchange('domain','topic',{durable:true});
 await channel.assertExchange('dead','direct',{durable:true});
 for(const priority of ['urgent','bulk']){
  const queue=`${service}.${priority}`;
  await channel.assertQueue(`${queue}.dead`,{durable:true});
  await channel.bindQueue(`${queue}.dead`,'dead',queue);
  await channel.assertQueue(queue,{durable:true,arguments:{'x-dead-letter-exchange':'dead','x-dead-letter-routing-key':queue}});
  await channel.bindQueue(queue,'domain',priority==='urgent'?'*.urgent':'*.bulk');
 }
 await channel.prefetch(10);
 return {connection,channel};
}
