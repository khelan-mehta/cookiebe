const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { v4: uuidv4 } = require('uuid');
const config = require('../config');

const s3Client = new S3Client({
  region: config.aws.region,
  credentials: {
    accessKeyId: config.aws.accessKeyId,
    secretAccessKey: config.aws.secretAccessKey,
  },
});

const uploadToS3 = async (file, folder = 'general') => {
  const fileExtension = file.originalname.split('.').pop();
  const key = `${folder}/${uuidv4()}.${fileExtension}`;

  const command = new PutObjectCommand({
    Bucket: config.aws.s3BucketName,
    Key: key,
    Body: file.buffer,
    ContentType: file.mimetype,
  });

  await s3Client.send(command);

  return `https://${config.aws.s3BucketName}.s3.${config.aws.region}.amazonaws.com/${key}`;
};

const deleteFromS3 = async (url) => {
  const urlParts = url.split('/');
  const key = urlParts.slice(3).join('/');

  const command = new DeleteObjectCommand({
    Bucket: config.aws.s3BucketName,
    Key: key,
  });

  await s3Client.send(command);
};

const getSignedUploadUrl = async (folder, filename, contentType) => {
  const fileExtension = filename.split('.').pop();
  const key = `${folder}/${uuidv4()}.${fileExtension}`;

  const command = new PutObjectCommand({
    Bucket: config.aws.s3BucketName,
    Key: key,
    ContentType: contentType,
  });

  const signedUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });

  return {
    signedUrl,
    key,
    publicUrl: `https://${config.aws.s3BucketName}.s3.${config.aws.region}.amazonaws.com/${key}`,
  };
};

const getSignedDownloadUrl = async (key) => {
  const command = new GetObjectCommand({
    Bucket: config.aws.s3BucketName,
    Key: key,
  });

  return getSignedUrl(s3Client, command, { expiresIn: 3600 });
};

module.exports = {
  uploadToS3,
  deleteFromS3,
  getSignedUploadUrl,
  getSignedDownloadUrl,
};
