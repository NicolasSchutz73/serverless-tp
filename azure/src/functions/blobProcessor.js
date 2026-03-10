const { app } = require('@azure/functions');
const { TableClient, AzureNamedKeyCredential } = require('@azure/data-tables');

app.storageBlob('blobProcessor', {
    path: 'uploads/{name}',
    connection: 'AzureWebJobsStorage',
    handler: async (blob, context) => {
        const blobName = context.triggerMetadata.name;
        const content = blob.toString('utf8');

        context.log(`Blob détecté : ${blobName}`);

        const connectionString = process.env.AzureWebJobsStorage;
        const tableClient = TableClient.fromConnectionString(
            connectionString,
            'processedFiles'
        );

        await tableClient.createTable().catch(() => {});

        await tableClient.createEntity({
            partitionKey: 'blob',
            rowKey: Date.now().toString(),
            fileName: blobName,
            processedAt: new Date().toISOString(),
            size: Buffer.byteLength(content),
            excerpt: content.substring(0, 100)
        });

        context.log(`Enregistrement Table Storage créé pour : ${blobName}`);
    }
});