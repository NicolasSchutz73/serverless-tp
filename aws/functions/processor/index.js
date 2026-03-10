const { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");
const { DynamoDBClient, PutItemCommand } = require("@aws-sdk/client-dynamodb");

const s3 = new S3Client({
  endpoint: "http://localstack:4566",
  region: "eu-west-1",
  forcePathStyle: true,
  credentials: { accessKeyId: "test", secretAccessKey: "test" }
});

const dynamo = new DynamoDBClient({
  endpoint: "http://localstack:4566",
  region: "eu-west-1",
  credentials: { accessKeyId: "test", secretAccessKey: "test" }
});

exports.handler = async (event) => {
  const record = event.Records[0];
  const bucket = record.s3.bucket.name;
  const key = record.s3.object.key;

  console.log(`Objet S3 détecté : ${key}`);

  const s3Response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const content = await s3Response.Body.transformToString();

  await dynamo.send(new PutItemCommand({
    TableName: "tp-results",
    Item: {
      id:          { S: Date.now().toString() },
      fileName:    { S: key },
      processedAt: { S: new Date().toISOString() },
      size:        { N: Buffer.byteLength(content).toString() },
      excerpt:     { S: content.substring(0, 100) }
    }
  }));

  console.log(`Enregistrement DynamoDB créé pour : ${key}`);
  return { statusCode: 200 };
};
