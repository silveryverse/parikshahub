export const endpoints={
 applications:process.env.APPLICATIONS_URL ?? 'http://localhost:3001',
 exams:process.env.EXAMS_URL ?? 'http://localhost:3002',
 scoring:process.env.SCORING_URL ?? 'http://localhost:3003',
 publication:process.env.PUBLICATION_URL ?? 'http://localhost:3004',
 gateway:process.env.GATEWAY_URL ?? 'http://localhost:3010',
 s3:process.env.S3_URL ?? 'http://localhost:8333',
 cardS3:process.env.CARD_S3_URL ?? 'http://localhost:8334',
 publicExams:process.env.PUBLIC_EXAMS_URL ?? 'http://localhost:3002'
};
