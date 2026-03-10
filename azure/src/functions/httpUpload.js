const { app } = require('@azure/functions');
const { BlobServiceClient } = require('@azure/storage-blob');

app.http('httpUpload', {
    methods: ['POST'],
    authLevel: 'anonymous',
    handler: async (request, context) => {
        const body = await request.json();
        const { name, content } = body;

        if (!name || !content) {
            return { status: 400, body: 'Missing name or content' };
        }

        const connectionString = process.env.AzureWebJobsStorage;
        const blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
        const containerClient = blobServiceClient.getContainerClient('uploads');

        await containerClient.createIfNotExists();

        const blockBlobClient = containerClient.getBlockBlobClient(name);
        await blockBlobClient.upload(content, Buffer.byteLength(content));

        context.log(`Blob créé : ${name}`);
        return { status: 200, body: `Fichier ${name} uploadé avec succès` };
    }
});